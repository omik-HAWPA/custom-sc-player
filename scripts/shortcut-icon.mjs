// A stable resource for Explorer even when the executable is replaced on update.
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
const images = [];
for (const size of sizes) {
  const svg = size <= 32 ? "assets/app-icon-small.svg" : "assets/app-icon.svg";
  const png = await sharp(svg, { density: 600 }).resize(size, size).png().toBuffer();
  const entry = 6 + images.length * 16;
  header[entry] = header[entry + 1] = size % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  images.push(png);
  offset += png.length;
}
writeFileSync("build/sc-player.ico", Buffer.concat([header, ...images]));
