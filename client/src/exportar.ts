import { AlignmentType, Document, Footer, Packer, Paragraph, TextRun } from "docx";
import type { Documento } from "./api";

/** Nombre de archivo seguro a partir del nombre del documento. */
export const nombreArchivo = (nombre: string, ext: string) =>
  `${nombre.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "documento"}.${ext}`;

function descargar(blob: Blob, archivo: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: archivo });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function descargarTxt(doc: Documento) {
  descargar(new Blob([doc.texto], { type: "text/plain;charset=utf-8" }), nombreArchivo(doc.nombre, "txt"));
}

/** Títulos: líneas numeradas ("1. Quiénes somos"), "Artículo N." o en mayúsculas. */
const esTitulo = (linea: string) =>
  /^\s*(\d+[.)]|art[íi]culo\s+\d+|t[íi]tulo\s+[ivxlc\d]+|primero|segundo|tercero|cuarto|quinto|sexto|s[ée]ptimo|octavo)\b/i.test(linea) && linea.length < 90 ||
  (linea.length > 3 && linea.length < 90 && linea === linea.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(linea));

/** Documento corregido en Word: un párrafo por línea, títulos en negrita y [campos a completar] resaltados. */
export async function descargarDocx(doc: Documento) {
  const parrafos: Paragraph[] = [];
  for (const bloque of doc.texto.split(/\n\s*\n/)) {
    const lineas = bloque.split("\n");
    lineas.forEach((linea, i) => {
      const titulo = i === 0 && esTitulo(linea.trim());
      // Los campos entre [corchetes] quedan resaltados para que la empresa los complete.
      const partes = linea.split(/(\[[^\]]+\])/g).filter(Boolean);
      parrafos.push(
        new Paragraph({
          spacing: { after: i === lineas.length - 1 ? 200 : 40 },
          children: partes.map((t) =>
            /^\[[^\]]+\]$/.test(t)
              ? new TextRun({ text: t, highlight: "yellow", bold: titulo })
              : new TextRun({ text: t, bold: titulo }),
          ),
        }),
      );
    });
  }
  const pie = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: "Borrador revisado con el Auditor de Datos Personales. Completa los campos resaltados y valídalo con un abogado.", size: 16, color: "64748B" })],
      }),
    ],
  });
  const word = new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children: parrafos, footers: { default: pie } }],
  });
  descargar(await Packer.toBlob(word), nombreArchivo(doc.nombre, "docx"));
}
