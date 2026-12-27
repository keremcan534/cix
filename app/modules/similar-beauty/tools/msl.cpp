// Prints the Metal text the iPhone compiles at run time, so the iPhone build can compile it first (.github/workflows/ios.yml).
#include <stdio.h>
#include "../ios/SBShaders.h"
int main() { fputs(sb_metal_source().c_str(), stdout); }
