# CYD Bluetooth Speaker

This is a separate firmware for the ESP32-2432S028R (CYD). It advertises as
**KELA CYD Speaker** and receives music from a Mac or other Bluetooth A2DP
source. Audio is sent to the board's internal DAC and the wired speaker output.
The display and KELA touchscreen UI are not used while this firmware is running.

The board must have the original ESP32-WROOM-32 with Classic Bluetooth support.
The small speaker should remain connected to the board's **SPEAK** connector.
Mono downmix is enabled so both channels of stereo music are audible through
the single speaker.

## Build and flash on macOS

Install the PlatformIO CLI or the PlatformIO IDE extension first. Connect the
board over USB, then from the repository root run:

```sh
cd firmware/cyd-speaker
pio run -t upload
```

If PlatformIO cannot find the serial port, list available ports and use the
matching `/dev/cu.*` path:

```sh
pio device list
pio run -t upload --upload-port /dev/cu.usbserial-XXXX
```

After uploading, open **System Settings → Bluetooth** on the Mac and connect
to **KELA CYD Speaker**. Select it in **System Settings → Sound → Output** to
play Mac audio through the wired speaker. Use the Mac's volume controls to
adjust playback.

To return to the KELA touchscreen app, flash the separate project in
`device/esp32-cyd`. Each project replaces the firmware currently on the board.
