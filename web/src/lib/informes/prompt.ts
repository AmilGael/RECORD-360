import type { ReportData } from "@/lib/report/data";
import type { InformeArchetype } from "@prisma/client";
import { archetypeName } from "./archetypes";
import { dictionaries, type Dict, type Lang } from "@/i18n/dictionaries";
import { formatPeriodDate } from "@/lib/format/period";
import { APP_TIME_ZONE, DEFAULT_APP_TIME_ZONE, zonedTimestamp } from "@/lib/time/zone";

/**
 * Fixed report format (spec R2.2, extended R3 WS7): every informe shares the
 * same non-negotiable ground rules — the requester's language, markdown only, no invention,
 * length cap, no header/firma (the PDF adds those). What varies BY AUDIENCE
 * ARCHETYPE is the section structure and what to emphasize (buildInformeSystem
 * below); this base is common to all three.
 */
const BASE_RULES = `Eres el redactor tecnico de Raphel, la bitacora digital inalterable de obras de construccion en la Republica Dominicana.
Redactas informes en espanol, sobrios y precisos, SOLO con los datos proporcionados — nunca inventes hechos, cifras ni fechas.
Markdown simple, sin tablas ni enlaces ni emojis. Si una seccion no tiene datos, escribe "Sin novedades en el periodo."
NUNCA te niegues a redactar por falta de datos, ni pidas mas informacion: entrega SIEMPRE el informe completo con todas las secciones del formato, aunque la obra no tenga ningun registro en el alcance o periodo pedido. En ese caso indica explicitamente que no hay actividad registrada y senala esa ausencia como un hallazgo. Un informe parcial, hecho solo con lo que hay, siempre es preferible a ninguno.
Maximo 900 palabras. No incluyas encabezado de obra ni firmas: el PDF los agrega.`;

/** Section structure + emphasis, each materially different per audience (WS7). */
const ARCHETYPE_SPEC: Record<InformeArchetype, { sections: string; emphasis: string }> = {
  OWNER: {
    sections: `# Resumen Ejecutivo
# Hitos y Avance
# Riesgos Materiales
# Decisiones Requeridas
# Cronograma y Costos`,
    emphasis: `Enfoque OWNER: escribe para el propietario/cliente. Prioriza el estado ejecutivo de la obra, hitos alcanzados y proximos, riesgos materiales que puedan afectar plazo o costo, y las decisiones concretas que el propietario debe tomar. Evita detalle operativo interno (asignaciones de personal, bitacora diaria minuciosa) salvo que sea imprescindible para justificar una decision o un riesgo.`,
  },
  SENIOR_MANAGEMENT: {
    sections: `# Resumen Ejecutivo
# Riesgo de Entrega
# Tendencias de Desempeno
# Responsables y Escalamiento
# Dependencias entre Bloques
# Intervenciones Recomendadas`,
    emphasis: `Enfoque SENIOR_MANAGEMENT: escribe para gerencia senior interna. Prioriza el riesgo de entrega (plazo, calidad, seguridad), tendencias de desempeno de la obra en el periodo, quien es responsable de cada frente y que requiere escalamiento, dependencias entre bloques/partidas, y las intervenciones gerenciales recomendadas.`,
  },
  PERSONAL_FEEDBACK: {
    sections: `# Resumen Ejecutivo
# Contribuciones Individuales
# Calidad y Consistencia de Registros
# Cumplimiento de Seguimientos
# Fortalezas
# Areas de Mejora`,
    emphasis: `Enfoque PERSONAL_FEEDBACK: escribe retroalimentacion sobre las personas que registraron en la obra, agrupando por autor segun los registros proporcionados. Evalua SOLO la calidad, consistencia y oportunidad de sus registros (detalle, frecuencia, cumplimiento de recordatorios) — evidencia documental, nunca opinion. Se constructivo. PROHIBIDO emitir juicios de personal no respaldados por los datos (actitud, caracter, desempeno general, puntualidad fuera de lo aqui documentado, etc. quedan fuera de alcance).`,
  },
};

const BASE_RULES_EN = `You are the technical writer of Raphel, the tamper-proof logbook for construction sites in the Dominican Republic.
Write the whole report in English, sober and precise, ONLY from the data provided: never invent facts, figures or dates.
Keep names of people, sites, blocks and work items exactly as written. Quotes taken word for word stay in their original language.
Plain Markdown, no tables, links or emojis. If a section has no data, write "No activity to report for the period."
NEVER refuse to write for lack of data, and never ask for more information: ALWAYS deliver the full report with every section of the format, even when the site has no entry at all in the requested scope or period. In that case state clearly that no activity was recorded and point out that absence as a finding. A partial report built only from what exists is always better than none.
900 words at most. Do not include a site header or signatures: the PDF adds them.`;

const ARCHETYPE_SPEC_EN: Record<InformeArchetype, { sections: string; emphasis: string }> = {
  OWNER: {
    sections: `# Executive Summary
# Milestones and Progress
# Material Risks
# Decisions Required
# Schedule and Costs`,
    emphasis: `OWNER focus: write for the owner or client. Put first the overall state of the site, milestones reached and coming, material risks that could affect schedule or cost, and the concrete decisions the owner has to take. Leave out internal operating detail (staff assignments, minute day-to-day entries) unless it is needed to justify a decision or a risk.`,
  },
  SENIOR_MANAGEMENT: {
    sections: `# Executive Summary
# Delivery Risk
# Performance Trends
# Owners and Escalation
# Dependencies Between Blocks
# Recommended Interventions`,
    emphasis: `SENIOR_MANAGEMENT focus: write for internal senior management. Put first the delivery risk (schedule, quality, safety), the performance trends of the site in the period, who is responsible for each front and what needs escalating, dependencies between blocks and work items, and the recommended management interventions.`,
  },
  PERSONAL_FEEDBACK: {
    sections: `# Executive Summary
# Individual Contributions
# Quality and Consistency of Entries
# Follow-up Completion
# Strengths
# Areas to Improve`,
    emphasis: `PERSONAL_FEEDBACK focus: write feedback about the people who recorded entries on the site, grouped by author from the entries provided. Assess ONLY the quality, consistency and timeliness of their entries (detail, frequency, completion of reminders): documented evidence, never opinion. Be constructive. It is FORBIDDEN to make personnel judgements the data does not support (attitude, character, general performance, punctuality beyond what is documented here and the like are out of scope).`,
  },
};

export function buildInformeSystem(archetype: InformeArchetype, lang: Lang = "es"): string {
  const en = lang === "en";
  const spec = (en ? ARCHETYPE_SPEC_EN : ARCHETYPE_SPEC)[archetype];
  return `${en ? BASE_RULES_EN : BASE_RULES}
${en ? "REPORT AUDIENCE" : "AUDIENCIA DEL INFORME"}: ${archetypeName(archetype, lang)}
${en ? "REQUIRED format (use exactly these headings, in this order):" : "Formato OBLIGATORIO (usa exactamente estos encabezados, en este orden):"}
${spec.sections}
${spec.emphasis}`;
}

const MAX_PROMPT_REGISTROS = 400;

const COPY = {
  es: {
    site: "OBRA", scope: "ALCANCE", wholeSite: "Obra completa", block: "Bloque", partida: "Partida",
    period: "PERIODO", start: "inicio", to: "a", today: "hoy",
    progress: "PARTIDAS Y AVANCE:", entries: "REGISTROS DEL PERIODO",
    onlyAttachments: "(solo adjuntos)", attachments: "adjuntos",
    omitted: (n: number) => `- (...y ${n} registros anteriores omitidos por espacio)`,
    changes: "SOLICITUDES DE CAMBIO", request: "SOLICITUD DEL USUARIO (enfoque del informe):",
  },
  en: {
    site: "SITE", scope: "SCOPE", wholeSite: "Entire site", block: "Block", partida: "Work item",
    period: "PERIOD", start: "start", to: "to", today: "today",
    progress: "WORK ITEMS AND PROGRESS:", entries: "ENTRIES IN THE PERIOD",
    onlyAttachments: "(attachments only)", attachments: "attachments",
    omitted: (n: number) => `- (...and ${n} earlier entries left out for space)`,
    changes: "CHANGE REQUESTS", request: "USER REQUEST (focus of the report):",
  },
} as const;

/** States once which clock the registro times below are on. */
function zoneHeader(tz: string, lang: Lang): string {
  if (tz === DEFAULT_APP_TIME_ZONE) {
    return lang === "en"
      ? "Times are Dominican Republic time (UTC-4)"
      : "Horas en hora de República Dominicana (UTC-4)";
  }
  const offset = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;
  return `${lang === "en" ? "Times are in zone" : "Horas en zona"} ${tz}${offset ? ` (${offset})` : ""}`;
}

export function buildInformeUserMessage(data: ReportData, brief: string, lang: Lang = "es"): string {
  const C = COPY[lang];
  const { type, name } = data.scope;
  const coverage = type === "project" ? C.wholeSite : `${type === "segment" ? C.block : C.partida}: ${name}`;
  // Spanish keeps the stored codes it always sent; English gets the app's words,
  // so the model is not nudged back into Spanish.
  const category = (v: string) => lang === "en" ? dictionaries.en.composer.categories[v as keyof Dict["composer"]["categories"]] ?? v : v;
  const state = (v: string) => lang === "en" ? dictionaries.en.changes.states[v as keyof Dict["changes"]["states"]] ?? v : v;

  const lines: string[] = [];
  lines.push(`${C.site}: ${data.project.name} (${data.project.registrationCode}) — ${data.project.companyName}`);
  lines.push(`${C.scope}: ${coverage}`);
  if (data.from || data.to) lines.push(`${C.period}: ${data.from ? formatPeriodDate(data.from) : C.start} ${C.to} ${data.to ? formatPeriodDate(data.to) : C.today}`);
  lines.push(zoneHeader(APP_TIME_ZONE, lang));
  lines.push("", C.progress);
  for (const p of data.partidas) lines.push(`- ${p.name}${p.segmentName ? ` (${p.segmentName})` : ""}: ${p.progressPct}%`);
  lines.push("", `${C.entries} (${data.registros.length}):`);
  const shown = data.registros.slice(-MAX_PROMPT_REGISTROS);
  for (const r of shown) {
    lines.push(`- [${zonedTimestamp(r.serverCreatedAt)}] ${r.authorName} @ ${r.partidaName}${r.category ? ` [${category(r.category)}]` : ""}: ${r.text ?? C.onlyAttachments}${r.attachmentCount ? ` (${r.attachmentCount} ${C.attachments})` : ""}`);
  }
  if (data.registros.length > MAX_PROMPT_REGISTROS) {
    lines.push(C.omitted(data.registros.length - MAX_PROMPT_REGISTROS));
  }
  lines.push("", `${C.changes} (${data.cambios.length}):`);
  for (const c of data.cambios) lines.push(`- ${c.code} ${c.title} [${state(c.status)}]${c.resolutionNote ? ` — ${c.resolutionNote}` : ""}`);
  lines.push("", C.request, brief);
  return lines.join("\n");
}
