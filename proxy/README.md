# Modo demo con límite (Cloudflare Worker, gratis)

Con esto, quien abra VineReach Studio puede probarlo **sin su propia clave**: usa tu clave de Gemini a través de un pequeño servidor gratuito que pone un tope diario. Nadie ve tu clave.

- Cada persona (IP) puede crear **una sola empresa** (durante 30 días), además del ejemplo de Protos.
- Tope por persona: 30 peticiones al día, suficiente para su empresa, un calendario y unos cambios.
- Tope para todos juntos: 400 peticiones al día.
- Solo responde a peticiones de tu web (pablorii.github.io) y solo para los modelos que usa el Studio.
- Coste: 0 €. El plan gratuito de Cloudflare Workers da 100.000 peticiones al día, y su almacén KV gratuito da 1.000 escrituras al día (cada petición usa 2 o 3, por eso el tope global es 400).

Recomendación: crea una clave de Gemini **nueva, solo para la demo**, en un proyecto aparte de Google AI Studio. Así, si se agota su cupo, tu clave personal sigue funcionando.

## Pasos (unos 10 minutos)

1. Crea una cuenta gratis en [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) (sin tarjeta).
2. **Workers & Pages → Create → Create Worker.** Ponle de nombre `vinereach-demo` y pulsa **Deploy**.
3. Pulsa **Edit code**, borra lo que haya, pega el contenido de [`worker.js`](worker.js) y pulsa **Deploy**.
4. **Storage & Databases → KV → Create namespace.** Llámalo `vinereach-limits`.
5. Vuelve al worker → **Settings → Bindings → Add → KV namespace.** El nombre de la variable ha de ser `LIMITS` y el namespace, `vinereach-limits`.
6. **Settings → Variables and Secrets → Add.** Tipo **Secret**, nombre `GEMINI_KEY`, y como valor tu clave de Gemini para la demo. Guarda y vuelve a desplegar si te lo pide.
7. Copia la dirección del worker, del estilo `https://vinereach-demo.TU-CUENTA.workers.dev`, y pégala en `DEMO_PROXY` al principio de `ai.js` (o pásasela a Claude).

Opcional: en **Variables** puedes añadir `COMPANIES`, `PER_IP_DAY` y `GLOBAL_DAY` para cambiar los topes sin tocar el código.

## Respaldo cuando Gemini se satura (opcional)

Si Gemini está saturado, la web ya prueba sola los modelos gratis de OVHcloud, que no piden clave. Si además quieres un respaldo con tu propia clave gratis (por ejemplo, Groq u OpenRouter), añade en **Variables and Secrets**:

- `BACKUP_BASE`: la dirección de su API, por ejemplo `https://api.groq.com/openai/v1`
- `BACKUP_KEY` (Secret): tu clave de ese servicio
- `BACKUP_MODEL`: el nombre del modelo

Cuenta para los mismos topes que Gemini.

## Qué ve quien lo usa

Sin clave, la barra lateral pone **Modo demo** y el agente funciona. Cuando se acaba el tope, el mensaje dice que vuelva mañana o que pegue su propia clave gratis de Gemini. Si alguien pega su clave, usa la suya y no gasta de la tuya.
