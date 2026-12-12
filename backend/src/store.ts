import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Documento, TipoDocumento } from "./tipos.js";

// Almacenamiento local en disco: un JSON por documento. Sin base de datos.
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "storage");
mkdirSync(DIR, { recursive: true });

const docs = new Map<string, Documento>();
for (const f of readdirSync(DIR)) {
  if (!f.endsWith(".json")) continue;
  try {
    const d = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Documento;
    docs.set(d.id, d);
  } catch {
    /* archivo corrupto: se ignora */
  }
}

const persist = (d: Documento) => writeFileSync(join(DIR, `${d.id}.json`), JSON.stringify(d, null, 2));

export function listar() {
  return [...docs.values()]
    .sort((a, b) => b.creado.localeCompare(a.creado))
    .map(({ texto, auditoria, ...meta }) => ({
      ...meta,
      palabras: texto.split(/\s+/).filter(Boolean).length,
      puntaje: auditoria?.puntaje ?? null,
      auditado: !!auditoria,
      // Resumen para métricas globales (sin enviar el contenido)
      auditado_en: auditoria?.fecha ?? null,
      no_cumple: auditoria?.resultados.filter((r) => r.estado === "no_cumple").length ?? 0,
      parcial: auditoria?.resultados.filter((r) => r.estado === "parcial").length ?? 0,
      cumple: auditoria?.resultados.filter((r) => r.estado === "cumple").length ?? 0,
    }));
}

export const obtener = (id: string) => docs.get(id);

export function crear(nombre: string, tipo: TipoDocumento, formato: Documento["formato"], texto: string): Documento {
  const d: Documento = { id: randomUUID(), nombre, tipo, formato, creado: new Date().toISOString(), texto, auditoria: null };
  docs.set(d.id, d);
  persist(d);
  return d;
}

export function guardar(d: Documento) {
  docs.set(d.id, d);
  persist(d);
}

export function eliminar(id: string) {
  if (!docs.delete(id)) return false;
  rmSync(join(DIR, `${id}.json`), { force: true });
  return true;
}
