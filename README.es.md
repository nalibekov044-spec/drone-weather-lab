# Drone Weather Lab 0.9.7 Beta

[Русский](README.md) · [English](README.en.md)

El simulador muestra cómo el viento, la altitud, las hélices, los motores y la batería afectan a un multicóptero. La 0.9.7 añade el relieve, una base de hélices y motores, registros de vuelo de ArduPilot y PX4 y herramientas para la batería.

## Cómo abrirlo

Descomprime el archivo y abre **Drone-Weather-Lab-0.9.7-Beta.html** o `Start.cmd`.

## Novedades de la 0.9.7

- Relieve: alturas de 6 × 6 km alrededor del lugar del pronóstico (Copernicus, 90 m), mapa con la flecha del viento y perfil de alturas. Sobre crestas, colinas y escarpes el viento se acelera según Taylor y Lee (1984). Detrás de una cresta empinada se avisa de turbulencia.
- Tiempo: edad del pronóstico, último pronóstico sin internet, viento en km/h y nudos. Los fallos del servicio se explican tal como son.
- CAD: ensamblajes 3MF de Bambu Studio y PrusaSlicer, protección contra archivos dañados y bombas zip, masa de la pieza con paredes.
- Hélice por la teoría del elemento de pala (beta), comparada con datos de túnel de viento de UIUC. Desactivada por defecto.
- CFD: un disco que no cae en la malla ya no detiene el cálculo. La convergencia se mide en el último paso.
- Preajustes comparados con mediciones: la hélice del hexacóptero es la T-MOTOR P21 × 6,3 medida (empuje dentro del 0,71% de la tabla en vez de un 23% de más; estacionario 545 W en vez de 616). El dron de carreras se ajusta a toda la tabla T5147 (error medio de empuje 3,3%).
- Hélices y motores: base de 7 hélices y 4 motores con fuentes, tarjeta de Kv y mapa de rendimiento del motor. Las tablas de T-MOTOR y los archivos de UIUC se abren tal cual.
- Batería: Wh/kg, tiempo de carga, precalentamiento antes de un vuelo en frío y tu propia curva de descarga.
- Registros de vuelo ArduPilot .bin y PX4 .ulg: potencia, RPM, tensión de la batería frente al modelo y resistencia del paquete ajustada al registro. Betaflight se abre como CSV. El lector se comparó con pyulog y pymavlink en sus archivos de ejemplo públicos.

## Lo que trajo la 0.96.0

- Viento a la altura de vuelo: niveles del pronóstico a 10, 80, 120 y 180 m. La presión y la temperatura también se llevan a esa altura.

## Límites

El modelo no se ha comparado con un vuelo real de estos drones; los registros se comprobaron con ejemplos públicos. El modelo no reduce la capacidad de una batería fría. Las pruebas están en `docs/VERIFICATION-0.9.7.md`.
