export const TIPOS_DOCUMENTO = {
  politica_privacidad: "Política de privacidad",
  contrato_proveedor: "Contrato con proveedor (encargado de tratamiento)",
  consentimiento: "Formulario de consentimiento",
  laboral: "Contrato de trabajo / reglamento interno",
} as const;

export type TipoDocumento = keyof typeof TIPOS_DOCUMENTO;
export const esTipo = (t: unknown): t is TipoDocumento => typeof t === "string" && t in TIPOS_DOCUMENTO;

export type Gravedad = "alta" | "media" | "baja";
export type Estado = "cumple" | "parcial" | "no_cumple" | "no_aplica" | "sin_evaluar";

export interface Requisito {
  id: string;
  tipos: TipoDocumento[];
  tema: string;
  articulo: string;
  titulo: string;
  obligacion: string;
  que_buscar: string;
  gravedad: Gravedad;
  verificar?: boolean;
  /** Regex (sin distinguir mayúsculas) que el documento DEBE contener para poder "cumplir". Control determinista. */
  requiere?: string;
}

export interface Resultado {
  requisito_id: string;
  estado: Estado;
  evidencias: string[]; // citas LITERALES del documento
  explicacion: string;
  sugerencia: string;
  /** Cómo aplicar la sugerencia: reemplazar la primera evidencia o agregar texto nuevo. */
  accion?: "agregar" | "reemplazar" | "ninguna";
  /** "aplicado": el usuario aplicó la corrección propuesta (estado determinista, sin re-evaluar con IA). */
  origen?: "ia" | "aplicado";
}

export interface Auditoria {
  fecha: string;
  proveedor?: "ollama" | "claude";
  modelo: string;
  advertencia?: string;
  /** Puntajes sucesivos a medida que se aplican correcciones (el primero es el de la auditoría completa). */
  historial?: number[];
  /** El texto se editó a mano después de auditar: conviene volver a auditar. */
  desactualizada?: boolean;
  /** El puntaje incluye correcciones aplicadas por el usuario que la IA aún no verifica. */
  estimado?: boolean;
  resultados: Resultado[];
  puntaje: number | null; // % de cumplimiento sobre requisitos aplicables
  duracion_ms: number;
}

export interface Documento {
  id: string;
  nombre: string;
  tipo: TipoDocumento;
  formato: "txt" | "md" | "docx";
  creado: string;
  texto: string;
  auditoria: Auditoria | null;
}
