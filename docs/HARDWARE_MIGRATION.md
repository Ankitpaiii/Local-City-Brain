# Hardware migration status

The verified target is a Windows native C++17 process speaking JSON lines through Python pipes. Build with python scripts/build.py --test. The policy implementation is shared with firmware/esp32/main/main.cpp. The ESP-IDF application runs a single no-supply transition and performs no I/O. It is a design skeleton. With a separately installed ESP-IDF environment, from firmware/esp32 use idf.py set-target esp32 and idf.py build. No embedded image has been tested or flashed.

The GPIO, UART, SPI and Modbus ports in ports.hpp return unavailable. Pin placeholders are −1 until a board is chosen. The Python simulator supplies SensorAdapter, ActuatorAdapter, TransportAdapter and Clock. A future hardware implementation needs board-specific input validation, electrical isolation, fault monitoring, memory bounds, watchdog and timing tests. The current host uses dynamic containers. Establish per-board resource budgets before adapting it.

The virtual Raspberry Pi is illustrated in the Edge tab. A sample Linux supervisor unit is provided as civic.service for a prebuilt /opt/civic checkout. It is untested. A separate-host port must replace the SQLite virtual wiring and radio queue adapters with an appropriate test transport and provide authenticated key provisioning and clock handling.

SX1262 and ESP32 are model references only. Actual RF frequency, transmit power, modulation, payload limits, airtime, antenna matching, regional compliance and physical range remain unselected and unmeasured. No RF transmission is performed. The private virtual link does not implement a LoRaWAN network. The battery is a charge counter, with no verified electrical capacity model.
