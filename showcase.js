// ── Real example: Bodegas Protos ───────────────────────────────────────────
// A worked example built only from public data on bodegasprotos.com
// (checked 9 December 2026): the profile, the brand and every claim in the
// pieces come from there. It is a proposal to show how the Studio works,
// not content published by the brand. Loaded once, on an empty Studio.

const SHOWCASE_KEY = 'vr_showcase_protos';

// Photos published on bodegasprotos.com, shown from there.
const PROTOS_UPLOADS = 'https://www.bodegasprotos.com/wp-content/uploads/';
const PROTOS_PHOTOS = {
  panorama:  { url: PROTOS_UPLOADS + '2019/04/Panorama_protos10.jpg', que: 'Panorámica de la bodega (página Arquitectura)' },
  bodega1:   { url: PROTOS_UPLOADS + '2019/04/Bodega-Ribera-1.jpg.webp', que: 'La bodega en Peñafiel' },
  bodega7:   { url: PROTOS_UPLOADS + '2019/04/Bodega-Ribera-7-1024x684.jpg.webp', que: 'La bodega por dentro' },
  bodega8:   { url: PROTOS_UPLOADS + '2019/04/Bodega-Ribera-8-1024x843.jpg.webp', que: 'Arquitectura de la bodega' },
  bodega9:   { url: PROTOS_UPLOADS + '2019/04/Bodega-Ribera-9.jpg.webp', que: 'Bodega de la Ribera del Duero' },
  rogers:    { url: PROTOS_UPLOADS + '2019/04/Richard-Rogers.webp', que: 'Protos y Richard Rogers' },
  agora:     { url: PROTOS_UPLOADS + '2023/02/Agora-Imagen-ESI.jpg', que: 'Restaurante Ágora de Protos' },
  agora3:    { url: PROTOS_UPLOADS + '2023/02/Agora-3-3.jpg', que: 'Ágora de Protos' },
  protos27:  { url: PROTOS_UPLOADS + '2019/06/Protos27-e1563790288996.jpg.webp', que: 'Botella de Protos\'27' },
  protos27b: { url: PROTOS_UPLOADS + '2019/06/Protos_27-2-e1563790339926.jpg.webp', que: 'Protos\'27' },
  navidad:   { url: PROTOS_UPLOADS + '2026/12/IMG_0805-1.jpg', que: 'Aperitivos de Navidad con Santa Teresa' },
  gilda:     { url: PROTOS_UPLOADS + '2026/12/gilda-con-membrillo-167x300.jpg', que: 'Gilda con membrillo del recetario' },
};
const photo = (key) => ({ foto: PROTOS_PHOTOS[key].url });

function seedShowcase() {
  const company = Store.addCompany({
    showcase: true,
    layoutsV1: true,
    fuente: 'Bodegas Protos',
    redes: ['instagram', 'tiktok', 'linkedin'],
    aviso: 'Ejemplo real hecho con los datos públicos de bodegasprotos.com. Es una propuesta para enseñar el Studio, no contenido oficial de la marca.',
    ficha: {
      nombre: 'Bodegas Protos',
      sector: 'bodega',
      ubicacion: 'Peñafiel, D.O. Ribera del Duero',
      web: 'https://www.bodegasprotos.com/es/',
      redes_sociales: ['https://www.facebook.com/BodegasProtos', 'https://x.com/Bodegas_Protos'],
      resumen: 'Primera bodega de la Ribera del Duero, fundada en 1927 por 11 visionarios en Peñafiel. Hoy tiene vinos en Ribera, Rueda y Cigales, la bodega ribereña más visitada y su propio restaurante, Ágora de Protos.',
      historia: 'Fundada en 1927 por 11 visionarios en Peñafiel; Protos\'27 es su homenaje. Abrió al enoturismo en 2009 y ha recibido más de 254.000 visitantes.',
      tono: 'Clásico y orgulloso de su origen, cercano al hablar de mesa y de visitas',
      expresiones: ['La clave está en los orígenes', 'Ser primero', 'Acierta con Protos'],
      evitar: ['inventar premios o puntuaciones', 'tono juvenil o de chiste fácil'],
      diferencias: [
        'Primera bodega de la Ribera del Duero (1927)',
        'La bodega ribereña más visitada: más de 254.000 turistas desde 2009',
        'Bodega subterránea de crianza bajo Peñafiel y bodega de Richard Rogers – Alonso Balaguer (premio Civic Trust 2010)',
        'Restaurante propio, Ágora de Protos, en su primera bodega',
        'Vinos en tres denominaciones: Ribera del Duero, Rueda y Cigales',
      ],
      nombres: ['Peñafiel', 'Protos\'27', 'Carroa', 'Finca El Grajo Viejo', 'Protos 3er Año', 'Protos 5º Año', 'Protos Verdejo Reserva', 'Aire de Protos', 'Ágora de Protos', 'Tinta del País', 'Richard Rogers', 'Santa Teresa Gourmet'],
      publicos: ['enoturistas', 'consumidor final', 'restaurantes y tiendas', 'quien busca un regalo'],
      productos: [
        'Protos\'27: Tinta del País de viñedos de más de 50 años en Burgos, a 850 m; mínimo 16 meses en roble francés nuevo',
        'Protos 3er Año y Protos 5º Año (D.O. Ribera del Duero)',
        'Protos Verdejo y Verdejo Reserva (D.O. Rueda)',
        'Aire de Protos (D.O. Cigales)',
        'Carroa y Finca El Grajo Viejo',
      ],
      ofertas: [
        'Visita Denominaciones: bodega subterránea + bodega Richard Rogers + cata de 3 vinos + aperitivo, 1,5 h, 30 € (niños de 4 a 17 años, 10 €)',
        'Visita Grandes Vinos: cata de 4 vinos (Clarete, Verdejo Reserva, Protos\'27 y Carroa), 2 h, 50 €',
        'Regala una visita: bono con fecha abierta, válido hasta el 31 de diciembre de 2026',
        'Menú Ribera en Ágora de Protos con lechazo asado en horno de leña: 60 € con visita',
        'Menú Temporada en Ágora de Protos: 35 €, de lunes a viernes',
        'Sorteo del Calendario de Adviento de Protos',
      ],
      datos: [
        'El New York Times la cita como uno de sus destinos favoritos para visitar',
        'Récord de 40.000 visitas',
        'Bodega del Año para la revista Wine & Spirits',
        'Recetario de aperitivos de Navidad con Santa Teresa Gourmet (8 de diciembre de 2026): gilda con membrillo y Protos Verdejo Reserva 2022, volován trufado y Carroa 2021',
      ],
      temas: ['Los 11 fundadores de 1927', 'Bajo Peñafiel: la bodega subterránea', 'Regalar una visita en Navidad', 'Aperitivos de Navidad con Santa Teresa', 'Lechazo y Protos en Ágora', 'Tres denominaciones, una bodega', 'Arquitectura de Richard Rogers', 'Protos\'27 de viñas de altura'],
      marca: { colores: ['#91062a', '#001d30', '#b89068'], letra: 'clasica' },
      imagenes: Object.values(PROTOS_PHOTOS),
      fuentes: [
        'https://www.bodegasprotos.com/es/',
        'https://enoturismo.bodegasprotos.com/reserva/visitas',
        'https://www.bodegasprotos.com/es/vino/protos27/',
        'https://www.bodegasprotos.com/es/blog/bodegas-protos-y-santa-teresa-llegan-para-solucionar-el-aperitivo-de-estas-navidades/',
      ],
    },
  });

  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
  const campana = 'Navidad: que regalen una visita a Protos antes del 31 de diciembre';
  const s = (theme, tag, headline, body, extra = {}) => ({ theme, tag, headline, body, bullets: null, cta: null, sticker: null, foto: null, visual: '', ...extra });

  Store.addPiece(company.id, {
    formato: 'carousel', red: 'instagram', status: 'approved', campana,
    fecha: day(1), hora: '20:30', motivoHora: 'Por la noche se piensan y se compran los regalos',
    tema: 'Regala Peñafiel: la visita a Protos con fecha abierta',
    objetivo: 'Vender bonos regalo de visita antes del 31 de diciembre',
    angulo: 'Un regalo que es un plan: bajar a la bodega subterránea y comer en Ágora',
    estructura: ['gancho', 'la bodega subterránea', 'la cata', 'Ágora', 'cómo regalarlo', 'cta'],
    slides: [
      s('hook', 'Regalo de Navidad', 'Este año no regales una botella. Regala <em>bajar a por ella</em>.', 'Bajo Peñafiel, en la primera bodega de la Ribera del Duero.', { ...photo('bodega1'), layout: 'portada', visual: 'Pasillo de la bodega subterránea de crianza, iluminado, con barricas a ambos lados.' }),
      s('solution', 'Desde 1927', 'La bodega subterránea donde descansa Protos', 'La visita empieza bajo tierra y termina en la bodega de Richard Rogers, premio Civic Trust 2010.', { ...photo('bodega8'), layout: 'foto', visual: 'Contraste: galería subterránea y la cubierta de madera de la bodega de Richard Rogers.' }),
      s('feature', 'La cata', 'Dos visitas, dos regalos', null, { bullets: ['Denominaciones: 3 vinos y aperitivo, 30 €', 'Grandes Vinos: Protos\'27 y Carroa, entre otros, 50 €', 'Con obsequio al terminar'], ...photo('bodega7'), layout: 'producto', visual: 'Copas alineadas en la sala de cata con las botellas de cada vino detrás.' }),
      s('proof', 'Ágora de Protos', 'Y para rematar, <em>lechazo en horno de leña</em>', 'El Menú Ribera de Ágora de Protos, 60 € con la visita.', { ...photo('agora'), layout: 'portada', visual: 'Cazuela de lechazo saliendo del horno de leña de Ágora.' }),
      s('feature', 'Cómo funciona', 'Fecha abierta: que elija cuándo venir', 'El bono se compra ahora y se reserva el día que mejor le venga. Válido hasta el 31 de diciembre de 2026.', { layout: 'texto', visual: 'Tarjeta regalo de Protos sobre una mesa con papel de regalo y una copa.' }),
      s('cta', 'Ser primero', '254.000 personas ya han bajado. <em>Que la próxima sea quien tú quieras.</em>', null, { ...photo('panorama'), layout: 'portada', cta: 'Regala una visita', visual: 'Pareja brindando en la bodega subterránea.' }),
    ],
    caption: 'Este año, el regalo es un plan: bajar a la bodega subterránea de Protos en Peñafiel, catar y, si se tercia, quedarse a comer lechazo en Ágora.\n\nBono con fecha abierta. Lo tienes en el enlace de la bio.\n\n¿A quién se lo regalarías?',
    hashtags: ['#Protos', '#Peñafiel', '#RiberaDelDuero', '#enoturismo', '#regalosdeNavidad', '#bodegas', '#lechazo'],
  });

  Store.addPiece(company.id, {
    formato: 'carousel', red: 'linkedin', status: 'draft',
    fecha: day(2), hora: '08:45', motivoHora: 'LinkedIn se lee antes de empezar la jornada',
    tema: '1927: once fundadores y la primera bodega de la Ribera',
    objetivo: 'Posicionar la marca ante restaurantes y distribuidores',
    angulo: 'Protos\'27 como prueba de que el origen se sigue trabajando',
    estructura: ['gancho', 'origen', 'el vino homenaje', 'cómo se hace', 'cta'],
    slides: [
      s('hook', 'Ser primero', 'En 1927, <em>11 personas</em> fundaron la primera bodega de la Ribera del Duero', null, { ...photo('bodega9'), layout: 'portada', visual: 'Fotografía de archivo de la primera bodega en Peñafiel.' }),
      s('problem', 'El origen', '1927', 'Once visionarios fundan en Peñafiel la primera bodega de la Ribera del Duero. Ser los primeros obliga.', { layout: 'dato', visual: 'Detalle de una barrica antigua con la marca Protos.' }),
      s('solution', 'El homenaje', 'Protos\'27 lleva su año en el nombre', '10 años de investigación en cultivo, viñedos, barricas y levaduras de sus propias viñas.', { ...photo('protos27'), layout: 'portada', visual: 'Botella de Protos\'27 sobre fondo azul noche.' }),
      s('feature', 'Cómo se hace', 'Viñas de más de 50 años a 850 metros', null, { bullets: ['Tinta del País 100 %, de viñedos de Burgos', 'Vendimia a mano en cajas de 20 kg', 'Mínimo 16 meses en roble francés nuevo'], ...photo('protos27b'), layout: 'producto', visual: 'Viñedo viejo en altura con cajas de vendimia de 20 kg.' }),
      s('cta', 'Para tu carta', '¿Tu carta tiene un vino que cuente <em>de dónde viene</em>?', 'Protos\'27 marida con asados, cordero y caza.', { ...photo('bodega7'), layout: 'portada', cta: 'Hablemos', visual: 'Copa de Protos\'27 junto a un asado en una mesa de restaurante.' }),
    ],
    caption: 'En 1927, 11 viticultores de Peñafiel fundaron la primera bodega de la Ribera del Duero.\n\nProtos\'27 es su homenaje: Tinta del País de viñas de más de 50 años a 850 metros, vendimiada a mano en cajas de 20 kg y con un mínimo de 16 meses en roble francés nuevo. Detrás hay diez años de trabajo en viñedo, barricas y levaduras propias.\n\nEn sala, un vino con un origen así se explica en una frase y se recuerda.\n\n¿Qué vino de tu carta tiene la mejor historia que contar?',
    hashtags: ['#RiberaDelDuero', '#vino', '#hostelería', '#Protos', '#distribución'],
  });

  Store.addPiece(company.id, {
    formato: 'reel', red: 'instagram', status: 'draft', campana,
    fecha: day(3), hora: '19:30', motivoHora: 'Pico de Reels al salir del trabajo',
    tema: 'Bajo Peñafiel: 20 segundos en la bodega subterránea',
    objetivo: 'Despertar ganas de visita y llevar al bono regalo',
    angulo: 'Bajar las escaleras en primera persona',
    estructura: ['gancho', 'bajada', 'barricas', 'arriba', 'cta'],
    slides: [
      s('hook', '0–3 s', 'Debajo de Peñafiel hay esto', 'Plano subjetivo abriendo la puerta y empezando a bajar. Sin voz, solo pasos.', { ...photo('bodega7'), layout: 'foto', visual: 'Puerta de la bodega subterránea abriéndose hacia la escalera.' }),
      s('feature', '3–8 s', 'La primera bodega de la Ribera', 'Voz: «Aquí empezó todo en 1927.»', { ...photo('bodega1'), layout: 'portada', visual: 'Bajada por la escalera hasta la galería de barricas.' }),
      s('proof', '8–13 s', 'Aquí descansa Protos', 'Travelling lento por la galería; luz cálida sobre las barricas.', { ...photo('bodega9'), layout: 'foto', visual: 'Galería de crianza con filas de barricas.' }),
      s('solution', '13–17 s', 'Y arriba, Richard Rogers', 'Corte a la cubierta de madera de la bodega moderna. Voz: «Casi un siglo entre una y otra.»', { ...photo('rogers'), layout: 'portada', visual: 'Plano picado de la cubierta de la bodega de Richard Rogers.' }),
      s('cta', '17–20 s', 'Regálalo esta Navidad', 'Voz: «Visita con fecha abierta. Enlace en la bio.»', { ...photo('agora3'), layout: 'portada', cta: 'Regala una visita', visual: 'Brindis con dos copas en la sala de cata.' }),
    ],
    caption: 'Bajo Peñafiel, desde 1927. La visita también se regala, con fecha abierta 🎄 Enlace en la bio.',
    hashtags: ['#Protos', '#Peñafiel', '#bodegas', '#enoturismo', '#RiberaDelDuero'],
  });

  Store.addPiece(company.id, {
    formato: 'story', red: 'instagram', status: 'draft',
    fecha: day(4), hora: '13:00', motivoHora: 'Antes de comer, cuando se piensa el menú de las fiestas',
    tema: 'La gilda de Navidad con Santa Teresa',
    objetivo: 'Llevar al recetario de aperitivos y a la tienda',
    angulo: 'Reto de maridaje con la receta real del recetario',
    estructura: ['pregunta', 'la respuesta', 'enlace'],
    slides: [
      s('hook', 'Aperitivo de Navidad', 'Gilda con membrillo. ¿Qué vino le pones?', null, { ...photo('gilda'), layout: 'portada', sticker: 'Encuesta: Tinto · Blanco', visual: 'Gilda con membrillo, anchoa, aceituna y piparra sobre tabla de madera.' }),
      s('proof', 'La respuesta', 'Protos Verdejo Reserva 2022', 'Le planta cara al punto salino de la anchoa.', { layout: 'texto', visual: 'Copa de Verdejo Reserva junto a la gilda.' }),
      s('cta', 'Recetario', 'Cinco aperitivos más con Santa Teresa', 'Cada uno con su Protos.', { ...photo('navidad'), layout: 'portada', cta: 'Ver recetario', sticker: 'Enlace: Recetario Protos y Santa Teresa', visual: 'Mesa de aperitivos navideños del recetario.' }),
    ],
    caption: 'Pantalla 1: sticker de encuesta. Pantalla 3: sticker de enlace al recetario del blog. Mencionar a Santa Teresa Gourmet.',
  });

  Store.addPiece(company.id, {
    formato: 'post', red: 'instagram', status: 'published',
    fecha: day(-1), hora: '13:30', motivoHora: 'Hora de comer, se piensa en el plan del finde',
    tema: 'La bodega más visitada de la Ribera',
    objetivo: 'Prueba social para el enoturismo',
    angulo: 'La cifra de visitantes, contada desde Peñafiel',
    estructura: ['mensaje principal'],
    slides: [s('proof', 'Desde 2009', '254.000', 'personas han bajado a nuestra bodega en Peñafiel. La más visitada de la Ribera del Duero.', { ...photo('panorama'), layout: 'dato', visual: 'Escalinata de entrada a la bodega con visitantes.' })],
    caption: 'Desde 2009 abrimos las puertas de Peñafiel y ya son más de 254.000 visitantes. El New York Times nos cuenta entre sus destinos favoritos.\n\nVisitas desde 30 €. ¿Te apuntas?',
    hashtags: ['#Protos', '#enoturismo', '#Peñafiel', '#RiberaDelDuero', '#escapadas'],
  });

  Store.setActive(company.id);
}

function loadShowcaseOnce() {
  if (localStorage.getItem(SHOWCASE_KEY)) {
    // An earlier copy without photos: load it again with them.
    const old = Store.companies().find(c => c.showcase && !c.layoutsV1);
    if (old) { Store.removeCompany(old.id); seedShowcase(); }
    return;
  }
  localStorage.setItem(SHOWCASE_KEY, '1');
  if (!Store.companies().length) seedShowcase();
}
