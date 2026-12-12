export type Estado = "cumple" | "parcial" | "no_cumple" | "no_aplica" | "sin_evaluar";
export type Gravedad = "alta" | "media" | "baja";

export interface Requisito {
  id: string;
  tipos: string[];
  tema: string;
  articulo: string;
  titulo: string;
  obligacion: string;
  que_buscar: string;
  gravedad: Gravedad;
  verificar?: boolean;
}
export interface Resultado {
  requisito_id: string;
  estado: Estado;
  evidencias: string[];
  explicacion: string;
  sugerencia: string;
  accion?: "agregar" | "reemplazar" | "ninguna";
  origen?: "ia" | "aplicado";
}
export type Proveedor = "ollama" | "claude";
export interface Health {
  defecto: Proveedor;
  ollama: { activo: boolean; modelo: string; modeloListo: boolean };
  claude: { disponible: boolean; modelo: string };
}
export interface Auditoria {
  fecha: string;
  proveedor?: Proveedor;
  modelo: string;
  advertencia?: string;
  historial?: number[];
  desactualizada?: boolean;
  estimado?: boolean;
  resultados: Resultado[];
  puntaje: number | null;
  duracion_ms: number;
}
export interface DocMeta {
  id: string;
  nombre: string;
  tipo: string;
  formato: string;
  creado: string;
  palabras: number;
  puntaje: number | null;
  auditado: boolean;
  auditado_en: string | null;
  no_cumple: number;
  parcial: number;
  cumple: number;
}
export interface Documento {
  id: string;
  nombre: string;
  tipo: string;
  formato: string;
  creado: string;
  texto: string;
  auditoria: Auditoria | null;
}
export interface Propuesta {
  id: string;
  tipo: "parrafo" | "faltantes";
  original: string;
  propuesto: string;
  requisitos: string[];
  resumen: string;
  orden: number;
  alertas: string[];
}
export type EventoRefinar =
  | { tipo: "inicio"; total: number }
  | { tipo: "propuesta"; hechos: number; total: number; propuesta: Propuesta }
  | { tipo: "sin_cambios"; hechos: number; total: number }
  | { tipo: "fin" }
  | { tipo: "error"; mensaje: string };

/** Lee una respuesta NDJSON y entrega cada línea a medida que llega. */
async function leerNDJSON<T>(r: Response, onEvento: (e: T) => void) {
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error ?? `Error ${r.status}`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvento(JSON.parse(line));
    }
  }
}

export type Evento =
  | { tipo: "inicio"; total: number }
  | { tipo: "progreso"; hechos: number; total: number; resultados: Resultado[] }
  | { tipo: "fin"; auditoria: Auditoria }
  | { tipo: "error"; mensaje: string };

async function json<T>(r: Response): Promise<T> {
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
  return j;
}

export const api = {
  health: () => fetch("/api/health").then((r) => json<Health>(r)),
  tipos: () => fetch("/api/tipos").then((r) => json<Record<string, string>>(r)),
  requisitos: () => fetch("/api/requisitos").then((r) => json<Requisito[]>(r)),
  listar: () => fetch("/api/documentos").then((r) => json<DocMeta[]>(r)),
  obtener: (id: string) => fetch(`/api/documentos/${id}`).then((r) => json<Documento>(r)),
  eliminar: (id: string) => fetch(`/api/documentos/${id}`, { method: "DELETE" }).then((r) => json(r)),
  guardarTexto: (id: string, texto: string) =>
    fetch(`/api/documentos/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto }) }).then((r) => json<Documento>(r)),
  aplicar: (id: string, rid: string, proveedor: Proveedor) =>
    fetch(`/api/documentos/${id}/aplicar/${rid}?proveedor=${proveedor}`, { method: "POST" }).then((r) =>
      json<{ documento: Documento; insertado: string; resultado: Resultado }>(r),
    ),
  aplicarRefinamiento: (id: string, texto: string, cambios: { requisitos: string[]; texto: string }[]) =>
    fetch(`/api/documentos/${id}/aplicar-refinamiento`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto, cambios }) }).then((r) => json<Documento>(r)),
  ejemplos: () => fetch("/api/ejemplos", { method: "POST" }).then((r) => json<{ cargados: number }>(r)),
  subir: (archivo: File, tipo: string) => {
    const fd = new FormData();
    fd.append("archivo", archivo);
    fd.append("tipo", tipo);
    return fetch("/api/documentos", { method: "POST", body: fd }).then((r) => json<Documento>(r));
  },
  /** Auditoría completa: eventos de avance en streaming. */
  async auditar(id: string, proveedor: Proveedor, onEvento: (e: Evento) => void, signal: AbortSignal) {
    const r = await fetch(`/api/documentos/${id}/auditar?proveedor=${proveedor}`, { method: "POST", signal });
    await leerNDJSON(r, onEvento);
  },
  /** Fase 2: propuestas de reescritura por párrafo, en streaming. */
  async refinar(id: string, proveedor: Proveedor, onEvento: (e: EventoRefinar) => void, signal: AbortSignal) {
    const r = await fetch(`/api/documentos/${id}/refinar?proveedor=${proveedor}`, { method: "POST", signal });
    await leerNDJSON(r, onEvento);
  },
};
