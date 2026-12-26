import puppeteer from 'puppeteer-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GLB_PATH = resolve('public/models/BoomBox.glb');
const MAX_DIM = 512;
const JPEG_QUALITY = 0.85;

const raw = readFileSync(GLB_PATH);
const jsonLen = raw.readUInt32LE(12);
const gltf = JSON.parse(raw.slice(20, 20 + jsonLen).toString('utf8'));
const binOff = 20 + jsonLen + 8;
const binLen = raw.readUInt32LE(20 + jsonLen);
const bin = raw.slice(binOff, binOff + binLen);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});

try {
  const page = await browser.newPage();

  // Her gömülü PNG dokuyu tarayıcı canvas'ıyla 512x512 JPEG'e dönüştür (emissive dahil)
  const newImgBuffers = new Map();
  for (let i = 0; i < (gltf.images || []).length; i++) {
    const im = gltf.images[i];
    const bv = gltf.bufferViews[im.bufferView];
    const slice = bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const dataUrl = `data:${im.mimeType};base64,${slice.toString('base64')}`;

    const outB64 = await page.evaluate(async (url, maxDim, q) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(16, Math.round(img.width * scale));
      const h = Math.max(16, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      return c.toDataURL('image/jpeg', q).split(',')[1];
    }, dataUrl, MAX_DIM, JPEG_QUALITY);

    const outBuf = Buffer.from(outB64, 'base64');
    console.log(`image[${i}]: ${(slice.length / 1024).toFixed(1)} KB -> ${(outBuf.length / 1024).toFixed(1)} KB (512px JPEG)`);
    newImgBuffers.set(im.bufferView, outBuf);
    im.mimeType = 'image/jpeg';
  }

  // Tüm bufferView'ları 4-bayt hizalı yeni BIN bloğunda yeniden paketle
  const parts = [];
  let offset = 0;
  for (let i = 0; i < gltf.bufferViews.length; i++) {
    const bv = gltf.bufferViews[i];
    const data = newImgBuffers.has(i)
      ? newImgBuffers.get(i)
      : bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    bv.byteOffset = offset;
    bv.byteLength = data.length;
    parts.push(data);
    offset += data.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      parts.push(Buffer.alloc(pad, 0));
      offset += pad;
    }
  }
  const newBin = Buffer.concat(parts);
  gltf.buffers[0].byteLength = newBin.length;

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + newBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonChunkHdr = Buffer.alloc(8);
  jsonChunkHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHdr = Buffer.alloc(8);
  binChunkHdr.writeUInt32LE(newBin.length, 0);
  binChunkHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  const outGlb = Buffer.concat([header, jsonChunkHdr, jsonBuf, binChunkHdr, newBin]);
  writeFileSync(GLB_PATH, outGlb);
  console.log(`BoomBox.glb: ${(raw.length / 1048576).toFixed(2)} MB -> ${(outGlb.length / 1048576).toFixed(2)} MB (${(outGlb.length / 1024).toFixed(1)} KB)`);
} finally {
  await browser.close();
}
