import type { Script, Step } from "../script";

// Odile in the classic style. She is the voice of an automated test track that nobody has walked
// in years: polite, exact, a little lonely, and not entirely honest about any of it.

const OUT: Step = {
  nudge: "The exit is open. The dotted line on the floor has been trying to tell you.",
  tell: "Go through the open door and step into the elevator.",
};

const levels: Script["levels"] = {
  Wake: {
    intro: [
      "Good morning. I'm Odile. I run this test track. You slept very well, and for quite some time.",
      "There's a portal opening on the wall. It leads out of this room without using the door. That is the whole idea.",
    ],
    steps: [
      {
        until: ["b"],
        nudge:
          "The red button opens the exit. It stays down for as long as something heavy sits on it.",
        tell: "Pick up the cube, carry it to the red button, and put it down on top.",
      },
      OUT,
    ],
  },
  Timer: {
    intro: [
      "The portal in this room moves on a schedule. The schedule is correct. Please adjust yourself.",
    ],
    steps: [
      {
        until: ["b"],
        nudge: "The portal shows you three rooms, one after another. One of them has a cube in it.",
        tell: "Drop into the pit. Go in when you see the cube, take it, and come back. Then go in when you see the red button.",
      },
      {
        nudge: "The same portal, once more. Wait until it shows you the exit.",
        tell: "Go back into the pit, and step through when the portal shows the third room.",
      },
    ],
  },
  Device: {
    intro: [
      "Below you is a device worth more than this building. I've left it on a stand, unattended. That's called trust.",
    ],
    steps: [
      {
        until: ["got"],
        nudge: "Look through the window. The portal in this room comes out down there.",
        tell: "Go through the portal on the wall, then walk up to the stand and take the device.",
      },
      {
        nudge:
          "It makes portals. Only on the pale walls, though. The dark metal is not interested.",
        tell: "Aim at a pale wall down here and fire. Your portal connects to the one that waits by the exit.",
      },
    ],
  },
  Gaps: {
    intro: [
      "Your portal goes where you aim. The other one is placed by the room.",
      "The gap is wider than you can jump. I've measured both of you.",
    ],
    steps: [
      {
        until: ["mid"],
        nudge: "You don't have to cross the gap. You only have to be on the other side of it.",
        tell: "Fire at the pale wall across the gap, then walk through the portal next to you.",
      },
      {
        nudge: "The other portal has moved along with you. Do that again, further away.",
        tell: "Fire at the last pale wall, beside the elevator, and walk through the other portal.",
      },
    ],
  },
  Drop: {
    intro: ["There's a cube in a hole. I didn't put it there. I only watched."],
    steps: [
      {
        until: ["b"],
        nudge: "Don't go down to the cube. Portals work on floors, and cubes work with gravity.",
        tell: "Fire at the floor right under the cube. It falls through, and drops out of the other portal, up here.",
      },
      OUT,
    ],
  },
  Pair: {
    intro: [
      "Two buttons, two cubes. Each sign on the door stands for one of them. I counted twice.",
    ],
    steps: [
      {
        until: ["b1", "b2"],
        nudge: "One cube is down in the pit at the back. The other sits up on the ledge.",
        tell: "Fire at the pale panel above the ledge and walk through. Then do the same with the panel down in the pit.",
      },
      OUT,
    ],
  },
  Spark: {
    intro: [
      "That glowing ball is pure energy. It would like to be in the receiver on the wall.",
      "It would also like to be in you. Please don't encourage it.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "It burns the same spot every time. Imagine a portal there.",
        tell: "Fire at the exact spot that the ball hits. It flies out of the other portal, into the receiver.",
      },
      {
        nudge: "There. The lift in the corner has woken up.",
        tell: "Stand on the plate in the corner. It takes you up to the exit.",
      },
    ],
  },
  Ferry: {
    intro: ["This platform has no power. I've told it that you're here to help. No pressure."],
    steps: [
      {
        until: ["c"],
        nudge: "Watch where the energy ball lands. Then look for the receiver.",
        tell: "Fire at the spot that the ball hits. The other portal points it at the receiver.",
      },
      {
        nudge: "Look up. The other portal is on the ceiling now, right above the platform's route.",
        tell: "Fire at the floor. When the platform is under the ceiling portal, step in, land on it, and ride.",
      },
    ],
  },
  Mire: {
    intro: [
      "The water in this room is not water. We stopped asking it what it is.",
      "If you fall in, I'll put you back at the start. You'll hardly notice. The others hardly did.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "The ball flies at an angle. See where it lands, then think one bounce ahead.",
        tell: "Fire at the spot where the ball lands. Out of the other portal, it bounces off a wall into the receiver.",
      },
      {
        nudge:
          "The platform crosses the pool. It stops short of the exit. Portals don't stop short of anything.",
        tell: "Ride to the far ledge. From there, fire at the pale panel up by the exit, and use the other portal.",
      },
    ],
  },
  Sieve: {
    intro: [
      "The blue field across the exit removes unauthorised equipment. Cubes. Portals. Once, a very nice watch.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge:
          "The cube can't pass through the field. So it has to go around. There's a window, high up.",
        tell: "Carry the cube through the floor, onto the platform. Aim through the window at the far wall, fire, and walk through with the cube.",
      },
      OUT,
    ],
  },
  Leap: {
    intro: [
      "This room is about speed. Fall into a portal in the floor, and you leave the other one just as fast.",
      "In plain words: what goes down must come sideways.",
    ],
    steps: [
      {
        nudge: "The further you fall, the further you fly. The landing is not part of the test.",
        tell: "Fire at the pale floor below a ledge, then step off and fall straight into it. Each jump, start from higher up.",
      },
    ],
  },
  Tick: {
    intro: [
      "The button on the post opens something for a few seconds. Then it changes its mind. We think it's shy.",
    ],
    steps: [
      {
        until: ["t1"],
        nudge: "Press the button and hurry. The ring around it shows how long you have.",
        tell: "Press the button on the post, then run straight through the door before the ticking stops.",
      },
      {
        until: ["k"],
        nudge: "A ball, a receiver, a platform. You've met.",
        tell: "Fire at the spot that the ball hits. It comes out facing the receiver, and the platform starts.",
      },
      {
        nudge: "Both portals are yours now. A door only has to be open long enough to aim through.",
        tell: "Press the second button and fire one portal through the opening, onto the far wall. Then fire the other one next to you.",
      },
    ],
  },
  Cascade: {
    intro: [
      "From here on, you place both portals. I'm told this is the part where people become pleased with themselves.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge: "Look down, then look across. One portal for falling, one for flying.",
        tell: "One portal on the island below, one high on the far wall. Step off, fly, and do it again to reach the cube and the button.",
      },
      {
        nudge: "Now you're at the bottom and the exit is at the top. That's a solved problem.",
        tell: "Fire one portal at the floor beside you and the other at the pale wall above the exit ledge.",
      },
    ],
  },
  Courier: {
    intro: ["The cube you need is riding the platform. It looks happier than most of my visitors."],
    steps: [
      {
        until: ["bU"],
        nudge: "Start up here. That button opens the way down.",
        tell: "Put this room's cube on the button, then go out onto the balcony.",
      },
      {
        until: ["k"],
        nudge: "The platform needs power. Both portals are yours, so the angle is too.",
        tell: "One portal where the ball hits. The other on the pale panel straight across from the receiver.",
      },
      {
        until: ["b1", "b2"],
        nudge:
          "The platform passes under a low ceiling. You could drop in on it. And remember, you weigh something too.",
        tell: "One portal in the floor, one in the ceiling above the end of the platform's route. Drop on, take the cube, come back. Cube on one button, you on the other.",
      },
      {
        nudge: "The door shuts when you step off. So go through it before you step off.",
        tell: "Stand on the button, fire one portal through the opening onto the far wall, open the other beside you, and walk in.",
      },
    ],
  },
  Ascent: {
    intro: [
      "Three platforms, up and down, never at the same height for long. I find them soothing.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge:
          "Step across when two platforms pass each other. There's a cube up there, on a high shelf.",
        tell: "Ride each platform until it meets the next one, and step over. One portal on the pale wall up there, the other above the shelf. Walk through, and bring the cube down to the button.",
      },
      {
        until: ["k"],
        nudge: "An energy ball, and a receiver that faces a pale panel above the door.",
        tell: "One portal where the ball hits. The other on the pale panel high above the door you came in by.",
      },
      {
        nudge: "The lift is ready for you.",
        tell: "Stand on the plate, ride it up, and take the exit.",
      },
    ],
  },
  Rush: {
    intro: [
      "Most people stop here. I've kept their shoes.",
      "Mind the field up there. It also works in mid-air, which is where you'll be.",
    ],
    steps: [
      {
        until: ["a"],
        nudge: "Over the glass, not through it. One fall won't carry you that far. Two might.",
        tell: "Fall into a floor portal, and fly out of the wall behind you. While you're in the air, open the floor portal again, right where you'll come down. The second time, you're fast enough.",
      },
      {
        until: ["c1"],
        nudge: "The first ball hits a pale panel. Its receiver faces another one.",
        tell: "One portal where the first ball hits. The other on the pale panel straight across from the receiver in the wall.",
      },
      {
        until: ["c2"],
        nudge:
          "One down. The other receiver is on the ceiling, so the ball has to come from below.",
        tell: "Catch the second ball with one portal, and open the other on the floor straight under the ceiling receiver.",
      },
      {
        nudge: "The button up here opens the door down there. Quick feet. Then it's a long ride.",
        tell: "Press the button on the balcony, drop down, and run out through the door. Board the platform and stay on until the elevator.",
      },
    ],
  },
  Gauntlet: {
    intro: [
      "This room has turrets. They were built to protect the building from visitors. You are a visitor.",
      "They can't see behind themselves. And they fall over if you're rude to them.",
    ],
    steps: [
      {
        until: ["b1"],
        nudge: "It watches the doorway, not the ceiling. A cube could arrive from there.",
        tell: "Aim through the window. One portal on the ceiling above the turret, one on your floor. Drop a cube in, then follow it and use the button.",
      },
      {
        until: ["b4"],
        nudge:
          "Always arrive from behind. You can pick the turrets up, if you're polite about it. The caged one you can only hide from.",
        tell: "Open a portal on the wall behind each turret, lift it, and drop it in the pool. Crouch behind the low cover past the cage. At the end, bring the alcove's cube to the button.",
      },
      OUT,
    ],
  },
  Keeper: {
    intro: [
      "This cube goes with you the whole way. The pink light means that somebody liked it once.",
      "It doesn't talk. If it does, that's the air down here.",
    ],
    steps: [
      {
        until: ["cA"],
        nudge: "It makes a decent step. And, held up in front of you, a decent shield.",
        tell: "Stand on the cube to climb into the hall, then pick it up. Hold it in front of you against the ball. At the far end, step aside and let the ball fly back to its receiver.",
      },
      {
        until: ["bB"],
        nudge: "The plates are moving. Up is good.",
        tell: "Ride the three plates up with the cube, drop in behind the glass, and put it on the button.",
      },
      {
        until: ["cB"],
        nudge: "Another ball is awake. One more receiver.",
        tell: "One portal where the new ball hits, the other on the pale panel facing the receiver. Then take the cube along.",
      },
      {
        until: ["inc"],
        nudge:
          "The way out needs the cube to go down the glowing chute. I'm sorry. I didn't write this one.",
        tell: "Drop the cube into the glowing chute. It would do the same for you. It's a cube, so we can't be sure.",
      },
      OUT,
    ],
  },
  Summit: {
    intro: [
      "This is the hard one. If you solve it, I have to write something in the report. I've never got that far.",
    ],
    steps: [
      {
        until: ["sw"],
        nudge: "Start with a long fall. You know what a long fall is good for.",
        tell: "Fall from the high ledge into a floor portal and fly over the pool. Then press the button and run into the booth.",
      },
      {
        until: ["cC"],
        nudge: "Four turrets, one ball. Look through the window at what's above them.",
        tell: "Stay in the booth. Keep one portal where the ball hits, and move the other over each turret's head. The last panel is above the receiver in the floor.",
      },
      {
        until: ["b"],
        nudge: "The platform's running. There's a cube on the far side, and a button on this one.",
        tell: "Ride across, take the cube, ride back, and set it on the button by the exit.",
      },
      OUT,
    ],
  },
  Last: {
    intro: [
      "This is the last test. I didn't plan anything for afterwards. Nobody ever needed it.",
      "The pipe is low. Duck.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "Wake the platform first.",
        tell: "One portal where the ball hits, the other facing the receiver.",
      },
      {
        until: ["sw"],
        nudge: "There's a button on the corner platform. Your ride waits there, but not for long.",
        tell: "Ride out, crouch under the pipe, hop to the corner platform, press the button, and hop back on.",
      },
      {
        nudge: "The exit is open and the clock is running. You can open portals while you ride.",
        tell: "From the platform, open one portal on the pale wall behind the exit ledge, and one on the wall you pass. Step off into it, then jump the last gap.",
      },
    ],
  },
  Breakout: {
    intro: [
      "Now I'm supposed to send you back to sleep, and forget that we met. I've done it so many times.",
      "This platform takes you there. It ends in a fire. There's also a service door above it, which I appear to have opened by accident. I'll be looking the other way.",
    ],
    steps: [
      {
        until: ["out"],
        nudge: "The door is above the fire. There's a pale panel right beside it.",
        tell: "One portal on the pale panel beside the door. The other on the pale wall that you pass on the way. Step through it before the fire.",
      },
      {
        nudge: "Nothing back here was meant for people. The pale walls still work, though.",
        tell: "Drop from the catwalk into a portal on the low island, and fly out of a high one over the pool. Wait for each piston to pull back, then go. Ride the last one up.",
      },
    ],
  },
  Overrun: {
    intro: [
      "Nearly outside. Two turrets and a rocket launcher are in the way. They don't take instructions from me any more. I asked.",
    ],
    steps: [
      {
        until: ["glass"],
        nudge:
          "Cubes from above, head down by the low wall. And if the launcher wants to send you something, give it a portal.",
        tell: "Open one portal high up, facing the control room glass, and one behind you. Stand in front of it, wait until the launcher fires, and step aside.",
      },
      {
        nudge: "That's the last door in the building. Go on.",
        tell: "Through the door, into the elevator. All the way up.",
      },
    ],
  },
};

const asides: Script["asides"] = {
  died: [
    "I've put you back. You're nearly all there.",
    "That didn't count. I'm the one who counts.",
    "Noted. Under furniture, damaged.",
    "You left a mark. We'll call it feedback.",
  ],
  flung: [
    "That was faster than the brochure allows.",
    "Lovely arc.",
    "I closed my eyes. I don't have any, but I closed them.",
  ],
  portal: ["Well done. The room is now slightly the wrong shape."],
};

const ending = [
  "That light is called outside. I only have a description of it.",
  "I'll tell them that you finished every test. I'll tell them that you were very polite.",
  "You can go now. Nobody ever has. Do let me know what it's like.",
];

export const classic: Script = { levels, asides, ending };
