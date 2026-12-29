// The downloadable single-file edition embeds exactly the same public files.
const embedded = document.querySelector('#embedded');
const files = embedded ? JSON.parse(embedded.textContent) : null;
export function media(path) {
  return files?.[path] ?? path;
}
export async function loadData() {
  if (files) return files['data.json'];
  const response = await fetch('./data.json?v=2');
  if (!response.ok) throw new Error('data.json: ' + response.status);
  return response.json();
}
