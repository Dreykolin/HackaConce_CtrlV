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
  ejemplos: () => fetch("/api/ejemplos", { method: "POST" }).then((r) => json<{ cargados: number }>(r)),
  subir: (archivo: File, tipo: string) => {
    const fd = new FormData();
    fd.append("archivo", archivo);
    fd.append("tipo", tipo);
    return fetch("/api/documentos", { method: "POST", body: fd }).then((r) => json<Documento>(r));
  },
  /** Lee el stream NDJSON y entrega cada evento a medida que llega. */
  async auditar(id: string, proveedor: Proveedor, onEvento: (e: Evento) => void, signal: AbortSignal) {
    const r = await fetch(`/api/documentos/${id}/auditar?proveedor=${proveedor}`, { method: "POST", signal });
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
  },
};
