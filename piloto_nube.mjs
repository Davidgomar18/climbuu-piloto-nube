// Piloto de las subsecuencias, version para la NUBE.
//
// Diferencia con la version local: NO guarda ningun fichero de estado. Todo lo
// deduce de la API de Instantly en cada pasada, porque en la nube el disco es
// efimero y un fichero de estado se perderia entre ejecuciones.
//
// Que hace, cada vez que se ejecuta:
//   1. Si un lead esta marcado "Interesado" y NO ha recibido aun el correo del
//      video -> lo mete en la subsecuencia de interesados.
//   2. Si esta marcado "No interesado" y NO ha recibido la confirmacion de baja
//      -> lo mete en la subsecuencia de bajas.
//   3. Si ya recibio algun correo de la subsecuencia y ha respondido DESPUES de
//      ese correo -> lo saca, para que no reciba los siguientes.
//   4. EXCEPCION (19 nov 2026): si un "Interesado" pide cita directamente y no
//      pide ver el video, NO entra en ninguna subsecuencia y, si estaba dentro,
//      se le saca. A esa gente la contactamos nosotros por fuera, y los correos
//      automaticos solo estorban. La regla salio de cuatro respuestas reales y
//      el corte fue limpio, por las palabras que usaron:
//         "dame huecos y forma"      -> fuera (pide cita, no pide video)
//         "me pasas slots?"          -> fuera
//         "enviame video demo"       -> si entra
//         "encantado de verlo"       -> si entra
//      (sin nombres a proposito: este fichero puede acabar en un repositorio
//      publico, y quien escribio esos correos no tiene por que aparecer ahi.)
//
// Instantly no hace ninguna de las tres cosas por su cuenta: su disparador nativo
// no mueve leads, y las subsecuencias no paran al recibir respuesta (su propia
// documentacion dice que es intencionado).
//
// Variables de entorno:
//   INSTANTLY_API_KEY   obligatoria
//   APLICAR             "1" para actuar; cualquier otra cosa = solo informar
// 8 dic 2026: movido de la campana de septiembre a la de diciembre. La vieja
// quedo en status 3 (terminada) y su ultimo pendiente se decidio no enviar, asi
// que nada la atiende ya. Las subsecuencias van atadas a su campana madre por
// `parent_campaign`: estas tres constantes van juntas, no se cambia una sola.
//   antes: CAMPANA a2ddf4c5… · SUB_INTERESADOS 37f6c9ef… · SUB_BAJAS 59c640ab…
const CAMPANA = "16d3c207-0112-4880-bf79-a8dfa06c0f16";
const SUB_INTERESADOS = "efe25910-a09f-4e2a-af1b-c0a8da268014";
const SUB_BAJAS = "01cae871-5ce1-4380-af6a-a681ab0a6646";
const INTERESADO = 1;
const NO_INTERESADO = -1;
// 0 = «Out of Office» para Instantly. Una autorespuesta de ausencia cuenta como
// respuesta y para la secuencia del lead, y cuando pasa la fecha NO se reanuda
// nada: no hay API para eso (probado: PATCH status es de solo lectura y
// /resume, /unpause, /start son 404). `stop_on_auto_reply` ya esta en false, asi
// que esto solo pasa cuando el detector de Instantly NO reconoce la ausencia:
// paso con un lead que contesto en catalan a los 18 segundos y se quedo en 1 de
// 4 correos. No se puede arreglar con un ajuste, asi que al menos se avisa en
// cada pasada para que no quede enterrado.
const AUSENTE = 0;

// Como se reconoce que un lead ya ha recibido un correo de cada subsecuencia.
// Se mira el CUERPO, no el asunto: los correos del 4 de noviembre salieron con el
// asunto vacio y por asunto no se reconocerian, asi que el lead recibiria el video
// por segunda vez. El cuerpo no cambia.
// Van las dos redacciones, la de septiembre y la de diciembre: si cambia el copy
// y aqui no, el piloto no reconoce el envio y manda el video DOS VECES. Paso de
// verdad el 8 dic, al reescribir la subsecuencia («Aqui tienes el video que te
// comentaba» en vez de «Te dejo por aqui el video»). Si se vuelve a tocar ese
// parrafo, hay que anadir la marca nueva aqui.
const MARCAS_SUB = [
  // 1a: septiembre · 2a: diciembre. Comprobadas contra el copy vivo con
  // `con_clave.ps1 probar_marcas_piloto.mjs`, que es lo que hay que ejecutar
  // siempre que se toque el texto de la subsecuencia.
  ["el vídeo", /Te dejo por aqu[ií] el v[ií]deo|te coment[ée] que ten[ií]a un v[ií]deo/i],
  ["el seguimiento", /videollamada para conocernos/i],
  ["tu Calendly", /calendly\.com/i],
  ["el cierre", /cerrar el hilo/i],
];
const MARCA_BAJA = /sacado de nuestra lista de env[ií]os/i;

// A MANO, FUERA DE TODA AUTOMATIZACION.
// Cuando el usuario ya esta hablando con alguien por fuera, los correos
// automaticos estorban y delatan la secuencia. El clasificador de abajo pilla a
// quien PIDE cita, pero no estos casos, asi que van escritos.
// Se compara por dominio y tambien por correo suelto.
//   aticco.com (10 dic 2026): el lead es el CMO, contesto «te pongo en copia con
//   Paula, que evaluara tu propuesta», y Paula pidio el video y referencias desde
//   otra direccion que NO es lead. Si el piloto actuara, el video le llegaria al
//   CMO y no a ella. El usuario le responde por fuera.
//   mariamartinez@liogroup.com (10 dic): el usuario habla con ella por fuera.
//     Ya habia recibido el correo 1, asi que si contesta NO debe entrar en la
//     subsecuencia.
//   sergio.gonzalez@cett.cat (10 dic): igual. Ojo, va por correo exacto y NO por
//     dominio: su compañera marta.alfaro@cett.cat SI sigue en la campana y tiene
//     que recibir sus correos con normalidad.
const A_MANO = [
  /@aticco\.com$/i,
  /^mariamartinez@liogroup\.com$/i,
  /^sergio\.gonzalez@cett\.cat$/i,
];
const llevaAMano = (correo) => A_MANO.some((re) => re.test(String(correo || "").trim()));

// Quien pide cita directamente (y no pide el video) se queda fuera de todo.
// PIDE_VIDEO manda sobre PIDE_CITA: si alguien dice "mandame el video y luego
// agendamos", quiere el video, asi que entra en la subsecuencia.
const PIDE_CITA = /\b(huecos?|slots?|disponibilidad|agend(a|ar|amos|arlo)|reuni[oó]n|reunirnos|vernos|videollamada|llamada|llamarnos|cita|calendly|quedamos|meeting|call)\b/i;
const PIDE_VIDEO = /\b(v[ií]deos?|demo|verlo|vermelo|m[aá]ndamelo|env[ií]amelo|pasamelo)\b/i;
const NUESTROS = /@(start|info|get|my|join|try|use|go)climbuu\.com$/i;
// Cortes habituales de la cita del correo anterior. Hay que quitarla: nuestro
// propio texto lleva "videollamada" y "calendly", y si se cuela haria saltar
// PIDE_CITA en respuestas que no piden nada.
const CITA = /El \w{3},? \d|On \w{3},? \d|-----Mensaje original|^De: |\nDe: |\nFrom: |_{10,}/;

// Decide, solo con el texto, si alguien pide cita directa. Esta aparte y sin
// depender de nada para poder probarla: node piloto_nube.mjs --prueba
// yaTieneVideo: si ya se lo mandamos, nombrarlo no es pedirlo.
export const pideCitaDirecta = (texto, yaTieneVideo = false) => {
  if (!texto) return false;
  if (!PIDE_CITA.test(texto)) return false;
  if (yaTieneVideo) return true;
  return !PIDE_VIDEO.test(texto);
};

if (process.argv.includes("--prueba")) {
  // [texto, yaTieneVideo, deberia dar]
  const CASOS = [
    // los cuatro interesados reales, tal cual escribieron
    ["Buen dia Judit Pues hablamos un dia y les conocemos. Dame huecos y forma.", true, true],
    ["Muy buenas, Okey... estoy dispuesto a tener una reunión de 15' para ver. Me pasas slots para viernes?", true, true],
    ["Buenos días. Envíame vídeo demo. Saludos", true, false],
    ["Como quieras, yo encantado de verlo. Por el momento no tenemos pensado sacar esto fuera", true, false],
    // el caso que se me habia escapado
    ["Ya vi el vídeo, dame huecos para la semana que viene", true, true],
    // pide el video Y cita, pero aun no lo tiene: el video manda
    ["Mándame el vídeo y luego agendamos una llamada", false, false],
    // el mismo, cuando ya lo tiene: entonces es peticion de cita
    ["Mándame el vídeo y luego agendamos una llamada", true, true],
    // negativas y neutras, que no deben salir por aqui
    ["No, gracias", true, false],
    ["Gracias por tu mensaje, lo llevamos internamente", true, false],
    ["Estoy fuera de la oficina hasta el 22 de noviembre", true, false],
    ["", true, false],
    // la segunda respuesta de un lead que ya pidio cita: por si sola NO parece peticion de
    // cita, y por eso la clasificacion mira TODAS sus respuestas, no la ultima.
    ["Muy buenas, No he visto el vídeo, si me lo puedes volver a pasar. Jueves a las 14h perfecto.", true, false],
  ];
  let fallos = 0;
  for (const [texto, tiene, esperado] of CASOS) {
    const dio = pideCitaDirecta(texto, tiene);
    if (dio !== esperado) {
      fallos++;
      console.error(`MAL  esperaba ${esperado} y dio ${dio}  ·  video=${tiene}  "${texto.slice(0, 70)}"`);
    } else {
      console.log(`OK   ${dio ? "cita directa " : "subsecuencia"}  "${texto.slice(0, 60)}"`);
    }
  }
  console.log(fallos ? `\n${fallos} FALLOS` : `\n${CASOS.length} casos correctos`);
  process.exit(fallos ? 1 : 0);
}

const CLAVE = process.env.INSTANTLY_API_KEY;
if (!CLAVE) { console.error("falta INSTANTLY_API_KEY"); process.exit(1); }
const aplicar = process.env.APLICAR === "1";
const cab = { Authorization: `Bearer ${CLAVE}`, "Content-Type": "application/json" };
const sello = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const log = (t) => console.log(`${sello()}  ${t}`);

// Instantly solo admite 20 peticiones por minuto. Una pasada del piloto gasta
// unas 21 (7 paginas de leads + 14 de correos), o sea que va justo al limite
// por si sola: hacen falta la pausa entre paginas Y una espera larga al 429.
// La espera corta de antes (1,5 s x 4 = 9 s) no llegaba ni a cubrir el minuto
// de la ventana, y el 19 nov tumbo una pasada en cuanto hubo otra cosa pidiendo.
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const PAUSA = 3200;

async function api(ruta, opciones = {}) {
  for (let intento = 1; intento <= 5; intento++) {
    const res = await fetch(`https://api.instantly.ai/api/v2${ruta}`, { headers: cab, ...opciones });
    const texto = await res.text();
    if (res.ok) {
      try { return JSON.parse(texto); } catch { return {}; }
    }
    if (res.status === 429 || res.status >= 500) {
      await espera(8000 * intento);          // 8 + 16 + 24 + 32 = 80 s, mas que la ventana
      continue;
    }
    throw new Error(`HTTP ${res.status} en ${ruta}: ${texto.slice(0, 200)}`);
  }
  throw new Error(`${ruta}: sin respuesta tras 5 intentos`);
}

// ---- 1. los leads de la campana
const leads = [];
let after;
do {
  const p = await api("/leads/list", {
    method: "POST",
    body: JSON.stringify({ campaign: CAMPANA, limit: 100, ...(after ? { starting_after: after } : {}) }),
  });
  leads.push(...(p.items || []));
  after = p.next_starting_after;
  if (!(p.items || []).length) break;
  if (after) await espera(PAUSA);
} while (after);

// ---- 2. los correos ya enviados, para saber quien ha recibido que
const correos = [];
let despues;
do {
  const q = new URLSearchParams({ campaign_id: CAMPANA, limit: "100" });
  if (despues) q.set("starting_after", despues);
  const p = await api(`/emails?${q}`);
  correos.push(...(p.items || []));
  despues = p.next_starting_after;
  if (!(p.items || []).length) break;
  if (despues) await espera(PAUSA);
} while (despues);

// email -> correos de subsecuencia que ha recibido, de mas reciente a mas antiguo
const recibidos = new Map();
for (const e of correos) {
  const cuerpo = (e.body && e.body.html) || "";
  if (!cuerpo) continue;
  let que = null;
  if (MARCA_BAJA.test(cuerpo)) {
    que = "la baja";
  } else {
    for (const [nombre, patron] of MARCAS_SUB) {
      if (patron.test(cuerpo)) { que = nombre; break; }
    }
  }
  if (!que) continue;
  const quien = (e.to_address_email_list || "").split(",")[0].trim().toLowerCase();
  if (!quien) continue;
  if (!recibidos.has(quien)) recibidos.set(quien, []);
  recibidos.get(quien).push({ asunto: que, cuando: e.timestamp_created });
}
for (const lista of recibidos.values()) {
  lista.sort((a, b) => (b.cuando || "").localeCompare(a.cuando || ""));
}

// email -> cuando le mandamos el video por ultima vez, lo haya enviado la
// subsecuencia o lo hayamos escrito a mano. Se busca el enlace de Loom, que es
// lo unico identico en los dos casos.
const ENLACE_VIDEO = /loom\.com\/(share|v1\/videos)\/03f408c750184e60be02b274cb4dd456/i;
const videoEnviado = new Map();
for (const e of correos) {
  if (!NUESTROS.test((e.from_address_email || "").trim())) continue;
  const cuerpo = (e.body && e.body.html) || "";
  if (!ENLACE_VIDEO.test(cuerpo)) continue;
  const quien = (e.to_address_email_list || "").split(",")[0].trim().toLowerCase();
  if (!quien || NUESTROS.test(quien)) continue;
  const cuando = e.timestamp_created || "";
  if (cuando > (videoEnviado.get(quien) || "")) videoEnviado.set(quien, cuando);
}

// ---- 2b. TODAS las respuestas de cada persona, no solo la ultima.
// Solo lo que escribio ELLA: se corta la cita de nuestro correo y se miran los
// primeros 400 caracteres, que es donde esta siempre su mensaje de verdad.
const respuestas = new Map();
for (const e of correos) {
  const de = (e.from_address_email || "").trim().toLowerCase();
  if (!de || NUESTROS.test(de)) continue;
  const bruto = (e.body && (e.body.text || e.body.html)) || "";
  const plano = bruto.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  if (!respuestas.has(de)) respuestas.set(de, []);
  respuestas.get(de).push({ cuando: e.timestamp_created || "", texto: plano.split(CITA)[0].trim().slice(0, 400) });
}

// Se mira SI PIDIO CITA ALGUNA VEZ, no solo en la ultima respuesta. Si no, pasa
// esto: alguien escribe "dame huecos" (queda fuera, bien) y luego "ok, gracias";
// mirando solo la ultima ya no parece una peticion de cita, y como nunca recibio
// el video el piloto lo enrolaria y se lo mandaria. Justo lo que no queremos.
// Para cada respuesta se mira si el video ya estaba enviado EN ESE MOMENTO.
const primerVideo = (email) => (recibidos.get(email) || [])
  .filter((x) => x.asunto === "el vídeo").map((x) => x.cuando || "").sort()[0] || null;

const quiereCitaDirecta = (email) => {
  const suyas = respuestas.get(email) || [];
  const video = primerVideo(email);
  return suyas.some((r) => pideCitaDirecta(r.texto, Boolean(video) && r.cuando > video));
};

// ¿ha pedido el video y aun no se lo hemos mandado DESPUES de pedirlo?
// Para saber si se lo mandamos NO vale la frase de la subsecuencia: un correo
// escrito a mano dice otra cosa (uno real empezaba "Claro, aqui lo
// tienes otra vez") y el aviso saltaria para siempre. Lo que no cambia nunca es
// el enlace de Loom, asi que eso es lo que se busca.
const pendienteDeVideo = (email) => {
  const suyas = respuestas.get(email) || [];
  const peticiones = suyas.filter((r) => PIDE_VIDEO.test(r.texto)).map((r) => r.cuando).sort();
  if (!peticiones.length) return false;
  const ultimaPeticion = peticiones[peticiones.length - 1];
  return !((videoEnviado.get(email) || "") > ultimaPeticion);
};

// ---- 3. decidir
const meter = [];
const sacar = [];
const externos = [];
const ausentes = [];
const aMano = [];
for (const l of leads) {
  const quien = (l.email || "").toLowerCase();
  const suyos = recibidos.get(quien) || [];
  const estado = l.lt_interest_status;

  // los de la lista A_MANO no entran en nada, pase lo que pase
  if (llevaAMano(quien)) {
    if (estado !== undefined && estado !== null) aMano.push(l);
    continue;
  }

  if (estado === INTERESADO) {
    // pidio cita sin pedir el video: lo llevamos nosotros por fuera
    if (quiereCitaDirecta(quien)) {
      const suyas = respuestas.get(quien) || [];
      externos.push({
        lead: l,
        texto: (suyas[suyas.length - 1] || {}).texto || "",
        // A un contacto externo NO se le mete en la subsecuencia (son 4 correos,
        // y el del Calendly y el de cierre no pegan con alguien que ya tiene
        // reunion). Pero si pide el video, hay que mandarselo A MANO: esto avisa
        // de que esta pendiente, que si no nadie se entera. Caso real: un lead
        // pidio hora y despues "no he visto el video, pasamelo" (23 nov).
        pideVideo: pendienteDeVideo(quien),
      });
      continue;
    }
    if (!suyos.some((x) => x.asunto !== "la baja")) {
      meter.push({ lead: l, sub: SUB_INTERESADOS, etiqueta: "interesados" });
      continue;
    }
  } else if (estado === NO_INTERESADO) {
    if (!suyos.some((x) => x.asunto === "la baja")) {
      meter.push({ lead: l, sub: SUB_BAJAS, etiqueta: "bajas" });
    }
    continue;   // en bajas no hay seguimientos que cortar
  } else {
    // Se exige que HAYA respondido algo: el 0 tambien le sale a quien no tiene
    // estado puesto, y sin esta condicion avisaria de los 121 leads.
    if (estado === AUSENTE && l.timestamp_last_reply) ausentes.push(l);
    continue;
  }

  // ya esta dentro: ¿ha respondido despues del ultimo correo que le llego?
  const ultimo = suyos[0];
  const resp = l.timestamp_last_reply ? Date.parse(l.timestamp_last_reply) : 0;
  const env = ultimo?.cuando ? Date.parse(ultimo.cuando) : 0;
  if (resp && env && resp > env) sacar.push({ lead: l, desde: ultimo.asunto });
}

log(`leads ${leads.length} · correos de subsecuencia ya enviados ${recibidos.size} · ` +
    `por meter ${meter.length} · por sacar ${sacar.length} · contacto externo ${externos.length}` +
    `${ausentes.length ? ` · parados por ausencia ${ausentes.length}` : ""}` +
    `${aMano.length ? ` · a mano ${aMano.length}` : ""}` +
    `${aplicar ? "" : "   (SIMULACION)"}`);

for (const a of aMano) {
  log(`  A MANO ${a.email} — en la lista de los que se llevan por fuera.`
      + ` No le mando nada: lo atiende el usuario.`);
}

// Esto no se arregla solo: hay que reenviarles el primer correo A MANO sobre su
// hilo (como se hizo una vez a mano), nunca el paso 2, porque no leyeron el 1.
for (const a of ausentes) {
  log(`  ATENCION ${a.email} — parado por una autorespuesta de ausencia`
      + ` (respondio ${String(a.timestamp_last_reply).slice(0, 10)}).`
      + ` Instantly no lo reanuda: hay que reenviarle el primer correo A MANO.`);
}

// Los de contacto externo no entran en ninguna subsecuencia. Se intenta sacarlos
// por si alguno entro antes de existir esta regla; si ya estaban fuera, Instantly
// responde 400 "not in a subsequence" y no hay nada que hacer ni que avisar.
for (const x of externos) {
  log(`  CONTACTO EXTERNO ${x.lead.email} — pidio cita: "${x.texto.slice(0, 80)}"`);
  if (x.pideVideo) log(`     ATENCION: ha pedido el video y no se le ha mandado desde entonces. HAY QUE ENVIARLO A MANO.`);
  if (!aplicar) continue;
  try {
    await api("/leads/subsequence/remove", { method: "POST", body: JSON.stringify({ id: x.lead.id }) });
    log(`     lo he SACADO de la subsecuencia en la que estaba`);
  } catch (e) {
    if (!/not in a subsequence/i.test(e.message)) log(`     FALLO al sacarlo: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 250));
}

for (const m of meter) {
  if (!aplicar) { log(`  [simulacion] meteria a ${m.lead.email} en ${m.etiqueta}`); continue; }
  try {
    await api("/leads/subsequence/move", {
      method: "POST",
      body: JSON.stringify({ id: m.lead.id, subsequence_id: m.sub }),
    });
    log(`  METIDO ${m.lead.email} en ${m.etiqueta}`);
  } catch (e) { log(`  FALLO al meter ${m.lead.email}: ${e.message}`); }
  await new Promise((r) => setTimeout(r, 250));
}

for (const s of sacar) {
  if (!aplicar) { log(`  [simulacion] sacaria a ${s.lead.email} (respondio tras "${s.desde}")`); continue; }
  try {
    await api("/leads/subsequence/remove", {
      method: "POST",
      body: JSON.stringify({ id: s.lead.id }),
    });
    log(`  SACADO ${s.lead.email} (respondio tras "${s.desde}")`);
  } catch (e) {
    // "not in a subsequence" es el resultado que buscabamos, no un fallo. Sin
    // esto, quien ya esta fuera y ha respondido despues generaria un
    // FALLO en cada pasada y ese ruido taparia un fallo de verdad.
    if (!/not in a subsequence/i.test(e.message)) log(`  FALLO al sacar ${s.lead.email}: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 250));
}

if (!meter.length && !sacar.length && !externos.length) log("nada que hacer");
