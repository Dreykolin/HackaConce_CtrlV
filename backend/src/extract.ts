import mammoth from "mammoth";

export type Formato = "txt" | "md" | "docx";

export function formatoDe(nombre: string): Formato | null {
  const ext = nombre.toLowerCase().split(".").pop();
  return ext === "txt" || ext === "md" || ext === "docx" ? ext : null;
}

/** Extrae texto plano normalizado. Las marcas se ubican sobre este texto. */
export async function extraerTexto(buf: Buffer, formato: Formato): Promise<string> {
  let t: string;
  if (formato === "docx") {
    const r = await mammoth.extractRawText({ buffer: buf });
    t = r.value;
  } else {
    t = buf.toString("utf8").replace(/^﻿/, "");
  }
  return t.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
