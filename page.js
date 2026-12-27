// The files are encrypted. The password never leaves this page: it only makes the key that opens them.
const $ = (id) => document.getElementById(id);
const bytes = (text) => new TextEncoder().encode(text);
const get = async (path) => {
  const reply = await fetch(path, { cache: "no-cache", signal: AbortSignal.timeout(60000) });
  if (!reply.ok) throw new Error("offline");
  return new Uint8Array(await reply.arrayBuffer());
};
/** A slow or lost piece is asked for again, so one bad moment doesn't lose the whole download. */
const getPiece = async (path) => {
  for (let tries = 1; ; tries++) {
    try {
      return await get(path);
    } catch (error) {
      if (tries === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, tries * 1000));
    }
  }
};
const AT_ONCE = 8;
const decrypt = (key, name, data) =>
  crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: bytes(name) }, key, data.slice(12));

async function unlock(word) {
  const { salt, rounds } = JSON.parse(new TextDecoder().decode(await get("lock.json")));
  const base = await crypto.subtle.importKey("raw", bytes(word), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: rounds },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const list = await get("list.bin");
  try {
    return { key, files: JSON.parse(new TextDecoder().decode(await decrypt(key, "list", list))) };
  } catch {
    throw new Error("password");
  }
}

function card(key, file) {
  const box = document.createElement("section");
  const add = (tag, text, parent = box) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  add("h2", file.title);
  add("p", file.about);
  if (!file.parts) return box;
  const button = add("button", `Download (${Math.round(file.size / 1e6)} MB)`);
  const said = add("p", "");
  const steps = add("ol", "");
  file.steps.forEach((step) => add("li", step, steps));
  button.onclick = async () => {
    const label = button.textContent;
    button.disabled = true;
    said.textContent = "";
    try {
      const parts = new Array(file.parts);
      let next = 0;
      let done = 0;
      const show = () => (button.textContent = `Downloading, ${Math.round((done / file.parts) * 100)}%`);
      const fetchPieces = async () => {
        while (next < file.parts) {
          const i = next++;
          const name = `${file.id}.${i}`;
          parts[i] = await decrypt(key, name, await getPiece(`${name}.bin`));
          done++;
          show();
        }
      };
      show();
      said.textContent = "Keep this page open until it finishes.";
      await Promise.all(Array.from({ length: AT_ONCE }, fetchPieces));
      const url = URL.createObjectURL(new Blob(parts, { type: file.type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      said.textContent = `${file.name} is in your downloads.`;
    } catch {
      said.textContent = "The download stopped. Check your connection, then try again.";
    }
    button.textContent = label;
    button.disabled = false;
  };
  return box;
}

$("gate").onsubmit = async (event) => {
  event.preventDefault();
  $("open").disabled = true;
  $("open").textContent = "Unlocking";
  $("say").textContent = "";
  try {
    const { key, files } = await unlock($("word").value);
    $("word").value = "";
    $("gate").hidden = true;
    $("lead").textContent = "Choose the file for your phone.";
    $("files").append(...files.map((file) => card(key, file)));
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "These versions work anywhere, without the Mac. Create an account in the app: it and your records stay on that phone. VELORA AI answers from your records, without the online AI or voice.";
    $("files").append(note);
    $("files").hidden = false;
  } catch (error) {
    $("say").textContent = error.message === "password" ? "That password isn't right." : "The page couldn't load. Check your connection, then try again.";
    $("word").select();
  }
  $("open").disabled = false;
  $("open").textContent = "Unlock";
};
