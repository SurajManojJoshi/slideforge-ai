import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { MAX_UNPACKED_BYTES, extractDocument } from "../../src/lib/documents/extract.ts";

const read = (filename, buffer) => extractDocument({ filename, mimeType: "", buffer });

test("an Office file that unpacks to gigabytes is refused, also when it lies about its size", async () => {
  const zip = new JSZip();
  zip.file("word/document.xml", Buffer.alloc(MAX_UNPACKED_BYTES + 1));
  const bomb = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 } });
  assert.ok(bomb.length < 3 * 1024 * 1024, "small enough to upload");
  for (const name of ["bomb.docx", "bomb.pptx", "bomb.xlsx"]) await assert.rejects(read(name, bomb), { status: 413, message: /unpacks to more than 200MB/ });
  // The same file claiming to hold 1,000 bytes (local and central headers).
  const liar = Buffer.from(bomb);
  for (const [signature, offset] of [["PK\x03\x04", 22], ["PK\x01\x02", 24]]) liar.writeUInt32LE(1000, liar.indexOf(signature, 0, "latin1") + offset);
  await assert.rejects(read("liar.docx", liar), { status: 413 });
});

test("files that are not what their name says are refused; real workbooks still open", async () => {
  await assert.rejects(read("notes.docx", Buffer.from("just text")), { status: 422 });
  await assert.rejects(read("deck.pptx", Buffer.from("%PDF-1.7 nope")), { status: 422 });
  await assert.rejects(read("setup.exe", Buffer.from("MZ")), { status: 415 });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Region", "Sales"], ["North", 10], ["South", 20], ["East", 30]]), "Sales");
  for (const type of ["xlsx", "xls"]) {
    const sheet = await read(`sales.${type}`, XLSX.write(book, { type: "buffer", bookType: type }));
    assert.deepEqual(sheet.numericSeries[0]?.values, [10, 20, 30], type);
  }
});
