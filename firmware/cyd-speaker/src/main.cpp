#include <Arduino.h>
#include "AudioTools.h"
#include "BluetoothA2DPSink.h"

namespace {
constexpr char kBluetoothName[] = "KELA CYD Speaker";

AnalogAudioStream speakerOutput;
BluetoothA2DPSink bluetoothSpeaker(speakerOutput);
}

void setup() {
  Serial.begin(115200);
  delay(300);

  bluetoothSpeaker.set_mono_downmix(true);
  bluetoothSpeaker.start(kBluetoothName);

  Serial.printf("Bluetooth speaker ready: %s\n", kBluetoothName);
}

void loop() {
  delay(1000);
}
