# DYNEXA REAL ECONOMY: texto del envío (español)

**Nombre:** DYNEXA REAL ECONOMY · **Lema:** De la lealtad real a la economía real.

**Continuidad:** continúa "DYNEXA: Real People, Real Loyalty" de ETHOnline 2026. Punto de partida: commit `5501852`.

## Qué es

DYNEXA nació como una app de lealtad para pequeños negocios en Bolivia. La dirección es una economía de negocios donde el valor que se reparte como lealtad pueda circular entre clientes, comercios, empresas y proveedores. La lealtad sigue siendo la forma de distribuir el valor; esta semana construimos las primeras piezas de lo que viene después.

## Qué existe hoy

1. **Distribución (en vivo):** campañas pagadas en USDC, GiftTokens o puntos DYNEXA fuera de cadena. Todavía no en DXA.
2. **Circulación (parcial):** el cliente envía USDC o un GiftToken a un amigo y paga en el POS.
3. **Intercambio (nuevo, testnet):** DXA tiene un pool de Uniswap v4 en Ethereum Sepolia y dos swaps exitosos.
4. **Orquestación (no construida):** no hay agente de tesorería. Nuestros agentes verifican evidencia y pagan recompensas; no tocan Uniswap.
5. **Liquidación (parcial, nueva):** empresas con roles, proveedores, facturas y solicitudes de pago decididas por reglas fijas. Llegan hasta "aprobado"; no mueven dinero.

## Novedades de esta semana

- Auditamos la app y corregimos nueve formas de mover dinero sin permiso, más un SSRF en el verificador. Pasan 46 tests de la API.
- Inicio de sesión verificado en el servidor, roles, verificación de empresas y registro de auditoría.
- Token DXA y pool v4 en Sepolia: swap de 5,000 DXA por 474.602106 tUSD con los contratos, y de 500 DXA por 44.969405 tUSD con un swap armado por la Trading API de Uniswap. Ambos igual a su cotización.

## Límites

Solo tokens de prueba; el pool no es un mercado. 1 DXA = Bs 1 es una referencia comercial nuestra: DXA no es moneda oficial, no tiene precio garantizado y no se puede canjear. No intentamos Bloxchain, ENS ni Hedera.

Repositorio: https://github.com/themaurixbo/dynexa-real-people-real-loyalty · App: https://realloyalty.dynexa.us · Video: <subir a ETHGlobal>
