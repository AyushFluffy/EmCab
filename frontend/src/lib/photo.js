async function open(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo');
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error('That photo could not be opened');
  }
}

/** Shrink a photo of a document without cropping it, keeping the writing readable. */
export async function toReadableJpeg(file) {
  const bmp = await open(file);
  const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // see-through PNGs would turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < 1.9 * 1024 * 1024) return url; // 1.5 MB once decoded, with room to spare
  }
  throw new Error('That photo is too detailed to send. Try taking it again.');
}

/** Square-crop and shrink a chosen photo in the browser, so only a small JPEG is uploaded. */
export async function toSmallJpeg(file) {
  const bmp = await open(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 320;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 320, 320);
  return canvas.toDataURL('image/jpeg', 0.85);
}
