/** Square-crop and shrink a chosen photo in the browser, so only a small JPEG is uploaded. */
export async function toSmallJpeg(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo');
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('That photo could not be opened');
  }
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 320;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 320, 320);
  return canvas.toDataURL('image/jpeg', 0.85);
}
