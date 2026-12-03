# Drone Weather Lab 0.9.7.5 Beta

[Русский](README.md) · [English](README.en.md)

El simulador muestra cómo el viento, la altitud, las hélices, los motores y la batería afectan a un multicóptero. La 0.9.7.5 trae todo lo planeado para la 0.98: una ruta con punto de no retorno, la probabilidad de llegar según conjuntos de pronósticos, engelamiento, abastecimiento de un campamento y tu propio modelo CAD en vuelo.

## Cómo abrirlo

Descomprime el archivo y abre **Drone-Weather-Lab-0.9.7.5-Beta.html** o `Start.cmd`.

## Novedades de la 0.9.7.5

- Ruta: puntos en el mapa o desde GPX, con altura sobre el terreno, velocidad, carga y tiempo en estacionario. Con el relieve cargado, el dron mantiene la altura sobre el suelo y pasa por encima de una cresta. Tiempo, energía y carga por tramo con el viento de los ajustes.
- Despegue, aterrizaje y punto de no retorno: subida y bajada por la teoría de cantidad de movimiento, aviso de anillo de vórtices en un descenso vertical rápido y efecto suelo.
- Mejor velocidad para el tiempo y para la distancia, con y contra el viento, y la respuesta a una ráfaga fuerte.
- Probabilidad de llegar: 31 miembros del conjunto de Open-Meteo y 1000 vuelos por la ruta, con la causa principal de los fallos. Ventana de vuelo por horas y los modelos ECMWF, GFS e ICON lado a lado.
- Engelamiento y nieve (modelo aproximado): cuántos minutos puede mantenerse el dron en el aire. Altitud de densidad junto a la densidad del aire.
- Abastecimiento de un campamento: viajes directos, un octocóptero portador con drones de suministro, oscilación de una carga colgada y fallo de dos motores en hexacópteros y octocópteros.
- Modelo CAD propio en vuelo: tabla de resistencia del CFD en el modelo de vuelo, inercia a partir de la malla, punto de montaje. Todos los gráficos se exportan a PNG y tienen zoom con la rueda.
- Corregido: una batería fría da menos carga, se leen los registros antiguos de ArduPilot (CURR), los valores vacíos del pronóstico ya no se toman como cero, los datos guardados dañados ya no bloquean la página y la lista de tipo de dron ya no se corta a 1024 px.

Detalles: `docs/CHANGES-0.9.7.5.md` (en inglés).

## Lo que trajo la 0.9.7

- Relieve con aceleración del viento sobre crestas, base de hélices y motores, registros de ArduPilot y PX4 y preajustes comparados con mediciones de T-MOTOR.

## Límites

El modelo no se ha comparado con un vuelo real de estos drones. El viento de la ruta es el mismo en toda su longitud. El punto de no retorno no cuenta el hielo en la vuelta, y la probabilidad de llegar no incluye el engelamiento ni la energía gastada en las ráfagas. El engelamiento, la nieve y la batería fría son aproximados. Las pruebas están en `docs/VERIFICATION-0.9.7.5.md`.
