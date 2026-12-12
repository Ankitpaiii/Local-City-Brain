#pragma once
#include <cstdint>
#include <cstddef>
namespace civic {
struct SensorAdapter { virtual bool read(float& value)=0; };
struct ActuatorAdapter { virtual bool set(int value)=0; virtual bool feedback(int& value)=0; };
struct Clock { virtual uint64_t millis()=0; };
struct TransportAdapter { virtual bool publish(const uint8_t*,size_t)=0; };
struct DisabledPort {
    bool read(uint8_t*,size_t) {return false;}
    bool write(const uint8_t*,size_t) {return false;}
};
struct GPIO : DisabledPort {};
struct UART : DisabledPort {};
struct SPI : DisabledPort {};
struct Modbus : DisabledPort {};
constexpr int sensor_pin=-1, output_pin=-1, supply_pin=-1, radio_select=-1;
}
