#include "policy.hpp"
#include "ports.hpp"
// Design target only. No I/O configuration, radio, or outputs enabled.
extern "C" void app_main() {
    civic::Fields unavailable{{"power",0},{"request",-1},{"kind",1}};
    (void)civic::step(unavailable);
}
