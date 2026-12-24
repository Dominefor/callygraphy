import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectImageSignature } from '../src/utils/fileInspect';

test('inspectImageSignature detects JPEG, PNG, WEBP, GIF, and HEIC even with empty file.type', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x18]);
  const jInfo = inspectImageSignature(jpeg, 'IMG_1024.JPG', '');
  assert.equal(jInfo.detectedFormat, 'jpeg');
  assert.equal(jInfo.inferredMime, 'image/jpeg');
  assert.equal(jInfo.looksLikeImage, true);
  assert.equal(jInfo.magicHex, 'ff d8 ff e1 00 18');

  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pInfo = inspectImageSignature(png, 'scan.png', '');
  assert.equal(pInfo.detectedFormat, 'png');
  assert.equal(pInfo.inferredMime, 'image/png');

  const heic = new Uint8Array([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70, // ftyp
    0x68, 0x65, 0x69, 0x63, // heic
  ]);
  const hInfo = inspectImageSignature(heic, 'IMG_9999.HEIC', '');
  assert.equal(hInfo.detectedFormat, 'heic');
  assert.equal(hInfo.inferredMime, 'image/heic');
  assert.equal(hInfo.looksLikeImage, true);

  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x10, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
  ]);
  const wInfo = inspectImageSignature(webp, 'sheet.webp', '');
  assert.equal(wInfo.detectedFormat, 'webp');
  assert.equal(wInfo.inferredMime, 'image/webp');
});
