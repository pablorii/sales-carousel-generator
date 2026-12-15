# Plan: manejar VineReach Studio desde WhatsApp (planteado, sin construir)

## Qué haría
Escribes al número de la herramienta, por ejemplo «Protos: 3 stories de la tienda para el puente» o «guía de Emilio Moro para enoturismo», y te contesta con un resumen y un enlace para revisar y aprobar en la web.

## Cómo, gratis
- **WhatsApp Cloud API de Meta**: es gratis responder cuando tú escribes primero. Así se abre una ventana de 24 h, con 1.000 mensajes de servicio gratis al mes por número (precios de Meta a diciembre de 2026). Meta da un número de prueba gratis para empezar.
- **Cloudflare Worker** (plan gratis): recibe los mensajes (webhook), llama a Gemini con tu clave y contesta. Es el mismo tipo de worker que el proxy de la demo.

## El cambio de fondo
Hoy las empresas y piezas se guardan solo en tu navegador (localStorage), así que el worker no las ve. Para WhatsApp habría que guardarlas también en Cloudflare (KV o D1, gratis) y sincronizar la web con ellas.

## Lo que tendrías que montar tú
1. Una cuenta de Meta for Developers y una app de WhatsApp. El número de prueba vale al principio.
2. Una cuenta de Cloudflare (la misma del proxy).
3. Pegar en el worker 3 secretos: el token de WhatsApp, el id del número y tu clave de Gemini.
4. Solo tu número en la lista de permitidos, para que nadie más la maneje.

## Esfuerzo estimado
- Primero, el worker con webhook y comandos básicos (crear contenido, guía, estado).
- Después, la sincronización web ⇄ Cloudflare.
