// Shrink a photo in the browser before upload (keeps documents small enough to store).
export async function compressImage(file, maxDim = 1400) {
  if (!file || !/^image\//.test(file.type)) throw new Error("Choose a photo (JPG, PNG or WebP).");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error("Couldn't read that photo.")); i.src = url; });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.78, 0.66, 0.54, 0.42]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length < 600000) return data;
    }
    throw new Error("That photo is too large. Try a smaller one.");
  } finally { URL.revokeObjectURL(url); }
}
