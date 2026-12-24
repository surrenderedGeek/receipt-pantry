// Shrinks a photo in the browser before it is sent: less upload, less Worker CPU, and the location data
// that phones put in photos is left behind, because only the pixels are redrawn.
const MAX_EDGE = 2400;
const MAX_CHARS = 3_500_000;

function load(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file could not be opened as a picture. Use a JPEG or PNG photo.")); };
    img.src = url;
  });
}

// File -> base64 JPEG (without the data: prefix).
export async function toJpeg(file) {
  const img = await load(file);
  let edge = MAX_EDGE;
  for (;;) {
    const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
    if (data.length <= MAX_CHARS || edge < 800) return data;
    edge = Math.round(edge * 0.8);
  }
}
