# VECTOR STARSHIP — 3D Retro Vector Arcade (Windows)

A 3D color vector graphics free-flight starship shooter inspired by classic 1980s vector arcade cabinets (*Star Wars*, *Elite*, *Battlezone*).

## How to Play on Windows

1. Run **`release\Vector Starship-win32-x64\Vector Starship.exe`** (or double-click **`Play Vector Starship.bat`**) — runs as a standalone native Windows desktop application with no browser or local server required.
2. Press **`F11`** or **`Alt+Enter`** at any time to toggle Fullscreen.
3. To rebuild the `.exe` after editing source files, run `npm.cmd run build:win`.

## Controls

### Mouse + Keyboard
- **Mouse** (or **Arrow Keys**): Pitch & Yaw steering
- **W / S** (or **Mouse Wheel**): Accelerate / Slow Down
- **Left Click** or **Ctrl**: Fire twin wingtip lasers
- **Right Click**, **F**, or **M**: Launch homing missile
- **T** or **Tab**: Missile Lock / Cycle target (also auto-locks aliens inside the seeker ring!)
- **Spacebar**: Deploy Repair & Resupply Drone directly ahead
- **Shift**: Afterburner boost
- **A / D** or **Q / E**: Roll ship
- **R**: Auto-level horizon
- **V**: Toggle **1st-Person Cockpit** / **3rd-Person Chase** camera
- **C**: Toggle Invert Pitch
- **Esc** or **P**: Pause

### Xbox Controller (USB or Bluetooth — with Dual-Rumble)
- **Left Stick**: Pitch & Yaw
- **D-Pad Up / Down** (or **Right Stick Y**): Accelerate / Slow Down
- **Right Stick X**: Roll
- **RT**: Fire Lasers
- **RB** or **A**: Launch Homing Missile
- **X**: Missile Lock / Cycle Target
- **D-Pad Right** or **View/Back**: Deploy Repair & Resupply Drone
- **LB**: Afterburner Boost
- **LT**: Airbrake
- **D-Pad Left**: Auto-level horizon
- **Y**: Toggle 1st-Person / 3rd-Person View
- **B**: Toggle Invert Pitch
- **Start / Menu**: Launch / Pause

## Mission Structure
- **Wave 1**: Retro UFO Scouts
- **Wave 2**: Fast Saucer Interceptors + Scouts
- **Wave 3**: Heavy War Saucers + Interceptors
- **Boss Battle**: **Alien Starbase** — destroy all **4 Shield Generators** to drop the core's protective energy field, take out its **Laser Turrets**, and obliterate the **Central Reactor Core**!
- **Resupply & Repair Drones**: Watch your 3D radar for pulsing **green `+` beacons** — fly through them to repair your shields (+45%) and restock homing missiles (+4).
