# VECTOR STARSHIP — 3D Retro Vector Arcade (Windows)

A 3D color vector graphics free-flight starship shooter inspired by classic 1980s vector arcade cabinets (*Star Wars*, *Elite*, *Battlezone*).

## How to Play on Windows

1. Run **`release\Vector Starship-win32-x64\Vector Starship.exe`** (or double-click **`Play Vector Starship.bat`**) — runs as a standalone native Windows desktop application with no browser or local server required.
2. Press **`F11`** or **`Alt+Enter`** at any time to toggle Fullscreen.
3. To rebuild the `.exe` after editing source files, run `npm.cmd run build:win`.

## Controls

### Mouse + Keyboard
- **Mouse** (or **Arrow Keys**): Pitch & Yaw steering
- **W / S** (or **Mouse Wheel**): Forward / Reverse thrust (S brakes first, rests at All Stop, then backs up)
- **X**: All Stop
- **Left Click** or **Ctrl**: Fire twin wingtip lasers
- **Right Click**, **F**, or **M**: Launch homing missile
- **T** or **Tab**: Missile Lock / Cycle target (also auto-locks aliens inside the seeker ring!)
- **Spacebar**: Deploy Repair & Resupply Drone directly ahead
- **Shift**: Afterburner boost (forward, or backward while in reverse)
- **A / D** or **Q / E**: Sidestep
- **R**: Level the nose
- **V**: Toggle **1st-Person Cockpit** / **3rd-Person Chase** camera
- **C**: Toggle Invert Pitch
- **Esc** or **P**: Pause and show the controls

### Xbox Controller (USB or Bluetooth — with Dual-Rumble)
- **Left Stick**: Pitch & Yaw
- **D-Pad Up / Down** (or **Right Stick Y**): Forward / Reverse thrust
- **Right Stick X**: Sidestep
- **RT**: Fire Lasers
- **RB** or **A**: Launch Homing Missile
- **X**: Missile Lock / Cycle Target
- **D-Pad Right** or **View/Back**: Deploy Repair & Resupply Drone
- **LB**: Afterburner Boost
- **LT**: Reverse thruster (analog)
- **D-Pad Left**: Level the nose
- **Y**: Toggle 1st-Person / 3rd-Person View
- **B**: Toggle Invert Pitch
- **Start / Menu**: Launch / Pause

## Mission Structure
- **Flight corridor**: The ship flies within a limited height band; the ALT gauge on the right shows where you are in it.
- **Alien fleet**: Each level has a fixed number of alien ships — 8 on Level 1, 4 more each level (up to 40). Aliens flash a closing ring just before they fire.
- **Boss Battle**: Clearing the fleet draws out the **Killer Station** — destroy all **4 Shield Generators**, then the **Reactor Core**, while dodging its **Laser Turrets** and **Main Cannon**. Every level adds another 40% of its Level 1 toughness.
- **Damage**: Shields soak up most of each hit, but the rest reaches your **hull** and cracks the screen. If the hull reaches zero, the ship is destroyed and you restart the level.
- **Resupply & Repair Drones**: Watch your 3D radar for pulsing **green `+` beacons** — fly through them to repair your shields (+45%), patch the hull (+12%, sealing recent cracks) and restock homing missiles (+4).
