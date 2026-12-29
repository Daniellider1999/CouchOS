# Changelog

## Not released yet

- Style Lichtspiel: Up on the Anime tile also shows the next releases of your shows that are more than a week away, with their
  date. Before, the row was missing between two seasons. Dates further away than a week no longer show just a weekday.
- Seanime signs itself out of AniList when AniList once answers "invalid token", and then only counts episodes on the PC without
  saying so. Couch OS notices that now, shows it in the Anime section, and after the next sign-in sends everything watched in
  the meantime to AniList by itself. Progress only moves forward, and nothing watched is downloaded again.
- Changing the status of a show tries again when AniList is slow, and checks whether the change arrived after all. The message
  says which show it is about and whether AniList did not answer or refused. A slow save never overwrites a newer choice, and a
  show keeps its score and dates when the list cannot be read.

## 1.3.0

- Style Lichtspiel runs much smoother on a 4K screen. The wallpaper, the change between two wallpapers and the dark shade over
  them are one picture now instead of several see-through layers (`ui/stage.js`). On a mini-PC with a Radeon 760M at 4K and 120 Hz,
  moving through the tiles went from about 75 to 110-120 pictures a second and the longest hang from 950 to about 60 ms.
- Now Playing: cover, visualizer and vignette are one picture as well, 60 -> 120 pictures a second. It closes with a plain fade.
- Animated paintings are read from the disk while they play instead of being loaded first: they start after about 0.6 s
  (2 to 4 s before) and need far less memory.
- Animated paintings move at the full rate of the screen at rest (up to 120 a second) and leave the graphics chip to the menu while
  tiles move. When other work on the PC makes them late they take it slower for some minutes, not for good as before.
- Fixed: an animated painting could stand still on one picture or move in jerks after a while. Where pictures follow each other
  very quickly one could be left out when reading ahead. Two and a half seconds are always ready now.
- Nothing is drawn while nobody sees it: on the black screen and behind an app the launcher needs almost no processor
  and graphics time. The start-up animations have the graphics chip to themselves.
- New, optional: a quiet restart about once a week at night (`tools/night-restart.ps1 -Install`, then `-On`). Only when the TV has
  been off for 30 minutes and no episode, stream, music, download or remote connection is running. Couch OS starts without
  animation and sound afterwards and checks that everything is back. Needs Home Assistant.
- Style Lichtspiel: the new episodes and next releases above the Anime tile stay hidden until you press Up. Down or B puts them
  away again, and a hint at the bottom shows when there is something.
- Fixed: a quick press right after B in Now Playing could still skip a song, which also started paused music.

## 1.2.0

- New live wallpaper **Wanderer** (style Lichtspiel): a 3D landscape that is drawn live instead of played, with rolling
  clouds, grass in the wind and a traveller. It never repeats and lowers its own resolution when a PC is too slow.
- New kind of live wallpaper, **animated paintings** (style Lichtspiel): a hand-drawn style loop that rests calmly and now and
  then plays its big moment. The pictures go straight to the graphics chip and the movement in between is calculated for
  each screen refresh, so no video is played. Make your own from a short film with [`dev/painting.py`](dev/painting.py).
- Live wallpapers draw nothing while an app is in front; animated paintings also give their memory back after 20 seconds.
- Fixed: a controller falling asleep (15 min without a press) drops out and comes back for about 3 s. That counted as
  switching it on: the TV went on by itself and off again 10 s later.
- Fixed: the Xbox button was ignored for up to 45 s after such a start, right after "Turn off", and when the TV had missed
  the first call. It now works again at once, or after 15 s if the TV stayed dark; Couch OS also repeats the call once by itself.
- The Xbox button opens the quick menu with the first press, also from the rest view and the dimmed home screen.
- "Soundbar is restarting": for homes with an own script that restarts the soundbar after a cold TV start
  (`ha.soundbar_script`, `ha.soundbar_automation`), the home screen says so before the TV goes dark.
- A controller that drops out within a minute after switching the TV on no longer turns it off.
- Six new start-up animations (style Lichtspiel): **First light**, **Corona**, **Flip board**, **Your window**, **Drops**
  and **Strings**, next to the **Classic** one. Settings -> System -> Start-up animation: left/right chooses, **Preview** plays it.
  **Random** (the default) picks a different one each time. Each has its own soft start-up sound, and the older sounds
  are quieter too.

## 1.1.0

- New versions show up in the menu: one button downloads, installs and restarts Couch OS.
- The first card now shows what you opened last. Moving over other tiles no longer changes it.
- The setup explains the TV, gaming PC and anime steps: **How it works** shows what you get and what to do. The
  [setup guide](docs/SETUP.md) covers all of it in detail, including the Seanime sign-in with AniList.

## 1.0.0

The first public version.
