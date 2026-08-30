import { gzipSync } from "fflate";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MAX_SKILL_PACKAGE_FILE_BYTES } from "@agentshub/shared/constants/skill-package";
import { extractSkillTarGzArchive } from "../../../src/main/services/skill-tar-extractor";

/**
 * FR-CLD-002 (skill-git-codeload-fallback): the tarball fallback extraction
 * must be bounded and traversal-safe, strip the single top-level
 * `repo-ref/` directory GitHub tarballs add, and honor pax long paths.
 */

function tarBlock(content: Buffer | string): Buffer {
  const data = typeof content === "string" ? Buffer.from(content) : content;
  const padded = Buffer.concat([
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
  return padded;
}

function tarHeader(
  filePath: string,
  size: number,
  type = "0",
  options: { prefix?: string; linkname?: string } = {},
): Buffer {
  const buf = Buffer.alloc(512);
  buf.write(filePath.slice(0, 100), 0, "utf8");
  buf.write("0000644\0", 100, "utf8");
  buf.write("0000000\0", 108, "utf8");
  buf.write("0000000\0", 116, "utf8");
  buf.write(size.toString(8).padStart(11, "0") + "\0", 124, "utf8");
  buf.write("00000000000\0", 136, "utf8");
  buf.write("        ", 148, "utf8");
  buf.write(type, 156, "utf8");
  if (options.linkname) {
    buf.write(options.linkname.slice(0, 100), 157, "utf8");
  }
  buf.write("ustar\0", 257, "utf8");
  buf.write("00", 263, "utf8");
  if (options.prefix) {
    buf.write(options.prefix.slice(0, 155), 345, "utf8");
  }
  let sum = 0;
  for (const byte of buf) sum += byte;
  buf.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "utf8");
  return buf;
}

function paxRecord(key: string, value: string): string {
  let length = key.length + value.length + 3;
  while (`${length} ${key}=${value}\n`.length !== length) {
    length = `${length} ${key}=${value}\n`.length;
  }
  return `${length} ${key}=${value}\n`;
}

function paxEntry(records: Record<string, string>): Buffer {
  const content = Buffer.from(
    Object.entries(records)
      .map(([key, value]) => paxRecord(key, value))
      .join(""),
    "utf8",
  );
  return Buffer.concat([tarHeader("PaxHeaders/0", content.length, "x"), tarBlock(content)]);
}

function tarFileEntry(filePath: string, content: string | Buffer): Buffer {
  const data = typeof content === "string" ? Buffer.from(content) : content;
  return Buffer.concat([tarHeader(filePath, data.length), tarBlock(data)]);
}

function tarSymlinkEntry(filePath: string, target: string): Buffer {
  return tarHeader(filePath, 0, "2", { linkname: target });
}

function tarGz(...entries: Buffer[]): Buffer {
  return Buffer.from(
    gzipSync(
      Buffer.concat([
        ...entries,
        Buffer.alloc(512),
        Buffer.alloc(512),
      ]),
    ),
  );
}

describe("extractSkillTarGzArchive", () => {
  let extractDir: string;

  beforeEach(async () => {
    extractDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "skill-tar-extract-"),
    );
  });

  afterEach(async () => {
    await fs.rm(extractDir, { recursive: true, force: true });
  });

  it("strips the single top-level directory when asked", async () => {
    const archive = tarGz(
      tarFileEntry("dbskill-main/SKILL.md", "---\nname: x\n---\nhi\n"),
      tarFileEntry("dbskill-main/docs/guide.md", "guide"),
      tarHeader("dbskill-main/docs/", 0, "5"),
    );

    await extractSkillTarGzArchive(archive, extractDir, {
      stripTopLevelDir: true,
    });

    await expect(
      fs.readFile(path.join(extractDir, "SKILL.md"), "utf8"),
    ).resolves.toContain("hi");
    await expect(
      fs.readFile(path.join(extractDir, "docs", "guide.md"), "utf8"),
    ).resolves.toBe("guide");
  });

  it("keeps the archive layout without the strip option", async () => {
    const archive = tarGz(tarFileEntry("repo-main/SKILL.md", "x"));

    await extractSkillTarGzArchive(archive, extractDir);

    await expect(
      fs.readFile(path.join(extractDir, "repo-main", "SKILL.md"), "utf8"),
    ).resolves.toBe("x");
  });

  it("honors pax long paths beyond the 100-char ustar field", async () => {
    const longPath = `repo-main/${"d".repeat(60)}/${"e".repeat(60)}.md`;
    const archive = tarGz(paxEntry({ path: longPath }), tarFileEntry(longPath, "long"));

    await extractSkillTarGzArchive(archive, extractDir, {
      stripTopLevelDir: true,
    });

    const files = await fs.readdir(path.join(extractDir, "d".repeat(60)));
    expect(files).toEqual(["e".repeat(60) + ".md"]);
  });

  it("rejects traversal entries instead of writing them", async () => {
    const archive = tarGz(tarFileEntry("../evil.txt", "nope"));

    await expect(extractSkillTarGzArchive(archive, extractDir)).rejects.toThrow(
      "Path traversal detected",
    );
    await expect(fs.readdir(extractDir)).resolves.toEqual([]);
  });

  it("never materializes symlinks", async () => {
    const archive = tarGz(
      tarFileEntry("repo-main/SKILL.md", "x"),
      tarSymlinkEntry("repo-main/escape", "/etc"),
    );

    await extractSkillTarGzArchive(archive, extractDir, {
      stripTopLevelDir: true,
    });

    await expect(fs.lstat(path.join(extractDir, "escape"))).rejects.toThrow();
  });

  it("skips ignore-policy entries such as .env", async () => {
    const archive = tarGz(
      tarFileEntry("repo-main/SKILL.md", "x"),
      tarFileEntry("repo-main/.env", "SECRET=1"),
    );

    await extractSkillTarGzArchive(archive, extractDir, {
      stripTopLevelDir: true,
    });

    await expect(fs.readdir(extractDir)).resolves.toEqual(["SKILL.md"]);
  });

  it("enforces the per-file size budget", async () => {
    const oversized = Buffer.alloc(MAX_SKILL_PACKAGE_FILE_BYTES + 1, 7);
    const archive = tarGz(tarFileEntry("repo-main/blob.bin", oversized));

    await expect(
      extractSkillTarGzArchive(archive, extractDir, { stripTopLevelDir: true }),
    ).rejects.toThrow("file size limit exceeded");
  });
});
