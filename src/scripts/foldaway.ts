import type { Script, Step } from "../script";

// Odile in the Foldaway style. She is the dispatcher of the Foldaway Post, a postal service that
// moves parcels by folding space, and you are its newest courier. Dry, tired, on your side.

const OUT: Step = {
  nudge: "The way out is open. Follow the lit cable, it always knows.",
  tell: "Go through the open door and stand in the lift.",
};

const levels: Script["levels"] = {
  Wake: {
    intro: [
      "Good morning, courier. I'm Odile, from dispatch. Welcome to the Foldaway Post.",
      "We don't carry parcels far. We fold far until it's near. That's a door in front of you. Walk through it.",
    ],
    steps: [
      {
        until: ["b"],
        nudge:
          "The round plate on the floor is a scale. It opens the way out, for something with a bit of weight.",
        tell: "Pick up the parcel, carry it to the scale, and put it down on top.",
      },
      OUT,
    ],
  },
  Timer: {
    intro: [
      "One of these doors can't decide where to be. Management calls it flexible.",
      "Look at where it leads. Step in when you like the view.",
    ],
    steps: [
      {
        until: ["b"],
        nudge: "The door down there shows you three rooms, one after another. One has your parcel.",
        tell: "Drop into the pit. Go in when you see the parcel, take it, and come back. Then go in when you see the scale.",
      },
      {
        nudge: "Same door, one more time. Wait until it shows you the way out.",
        tell: "Go back into the pit and step through when the door shows the third room.",
      },
    ],
  },
  Device: {
    intro: [
      "There's something for you downstairs. Go through the door, it's on a stand. I signed for it.",
    ],
    steps: [
      {
        until: ["got"],
        nudge: "Look through the window. The door in this room leads down there.",
        tell: "Go through the door on the wall, then walk up to the stand and take the device.",
      },
      {
        nudge:
          "That's a folder. It opens doors, but only on light tiles. The dark panels won't have it.",
        tell: "Aim at the light tiles down here and open your door. The other one already waits by the way out.",
      },
    ],
  },
  Gaps: {
    intro: [
      "Your door goes where you aim. The other one is set by the building.",
      "It's a partnership. The building won't thank you either.",
    ],
    steps: [
      {
        until: ["mid"],
        nudge:
          "Too far to jump. But you don't have to cross the gap. You only have to be on the other side.",
        tell: "Open your door on the light wall across the gap, then walk through the one next to you.",
      },
      {
        nudge: "The other door has followed you. Do it again, further.",
        tell: "Open your door on the last light wall, beside the lift, and walk through the other one.",
      },
    ],
  },
  Drop: {
    intro: ["A parcel has fallen in a hole. We never say lost. We say it's resting."],
    steps: [
      {
        until: ["b"],
        nudge: "Don't climb down to it. Let it come to you. Things fall through doors as well.",
        tell: "Open your door on the floor right under the parcel. It drops out of the other one, up here.",
      },
      OUT,
    ],
  },
  Pair: {
    intro: ["Two scales today, so two parcels. The door keeps count. It has one lamp for each."],
    steps: [
      {
        until: ["b1", "b2"],
        nudge: "One parcel is down in the pit at the back. The other sits up on the ledge.",
        tell: "Open your door on the light panel above the ledge and walk through. Then do the same with the panel down in the pit.",
      },
      OUT,
    ],
  },
  Spark: {
    intro: [
      "That spark has been bouncing around since Tuesday. It wants the bowl, up on the wall.",
      "Please don't hug it.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "It hits the same place every time. Imagine a door there.",
        tell: "Open your door exactly where the spark hits the wall. It will fly out of the other one, into the bowl.",
      },
      {
        nudge: "There. The lift plate is awake now.",
        tell: "Stand on the plate in the corner. It takes you up to the exit.",
      },
    ],
  },
  Ferry: {
    intro: [
      "The ferry isn't running. It needs a spark. Everything here needs a spark, or a signature.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "Follow the spark. See where it lands, and where the bowl is.",
        tell: "Open your door where the spark hits the wall. The other one points it at the bowl.",
      },
      {
        nudge: "Look up. The other door is on the ceiling now, right above the ferry's route.",
        tell: "Open your door on the floor. When the ferry is under the door up there, step in, land on it, and ride.",
      },
    ],
  },
  Mire: {
    intro: [
      "The red is sealing wax. Four hundred degrees. We used to seal a great many letters.",
      "If you fall in, we post you back to the start. No charge.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "The spark flies at a slant. Watch where it lands, then think one bounce ahead.",
        tell: "Open your door where the spark lands. Out of the other one, it bounces off a wall into the bowl.",
      },
      {
        nudge: "The ferry crosses the wax. It stops short of the exit, but doors don't.",
        tell: "Ride to the far ledge. From there, open your door on the light panel up by the exit, and use the other one.",
      },
    ],
  },
  Sieve: {
    intro: [
      "That curtain is customs. It keeps parcels. It keeps your doors, too. You it lets through, for some reason.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge:
          "The parcel can't go through customs. So it should go around. There's a window, high up.",
        tell: "Carry the parcel through the floor, onto the platform. Aim through the window at the far wall, open your door there, and walk through with the parcel.",
      },
      OUT,
    ],
  },
  Leap: {
    intro: [
      "Now the fun part. Fall into a door in the floor, and you leave the other one just as fast.",
      "Down becomes along. I failed physics, but I've seen the footage.",
    ],
    steps: [
      {
        nudge: "Speed goes in, speed comes out. The further you fall, the further you fly.",
        tell: "Open your door on the light floor below a ledge, then step off and fall straight into it. Each jump, start from higher up.",
      },
    ],
  },
  Tick: {
    intro: [
      "That's a bell. Ring it and something opens, for a moment. Then it remembers its hours.",
    ],
    steps: [
      {
        until: ["t1"],
        nudge: "Ring the bell and hurry. The ring around it shows how long you have.",
        tell: "Press the bell, then run straight through the door before the ticking stops.",
      },
      {
        until: ["k"],
        nudge: "A spark, a bowl, a ferry. You know how this goes.",
        tell: "Open your door where the spark hits. It comes out facing the bowl, and the ferry starts.",
      },
      {
        nudge: "You have both doors now. A door only has to be open long enough to aim through.",
        tell: "Ring the second bell and shoot a door through the opening, onto the far wall. Then open the other one next to you.",
      },
    ],
  },
  Cascade: {
    intro: [
      "Both doors are yours now. I'd say use them wisely, but nobody's checking. The auditors left in March.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge: "Look down, then look across. One door for falling, one for flying.",
        tell: "One door on the island below, one high on the far wall. Step off, fly, and do it again to reach the parcel and the scale.",
      },
      {
        nudge: "Now you're at the bottom and the exit is up. Convenient.",
        tell: "Open one door on the floor beside you and the other on the light wall above the exit ledge.",
      },
    ],
  },
  Courier: {
    intro: ["They've put a parcel on the ferry. On purpose. I've written a letter about it."],
    steps: [
      {
        until: ["bU"],
        nudge: "Start up here. That scale opens the way down.",
        tell: "Put this room's parcel on the scale, then go out onto the balcony.",
      },
      {
        until: ["k"],
        nudge: "The ferry needs its spark. Both doors are yours, so the angle is too.",
        tell: "One door where the spark hits. The other on the light panel straight across from the bowl.",
      },
      {
        until: ["b1", "b2"],
        nudge:
          "The ferry passes under a low ceiling. You could drop in on it. And remember, you weigh something too.",
        tell: "One door in the floor, one in the ceiling above the end of the ferry's route. Drop on, take the parcel, come back. Parcel on one scale, you on the other.",
      },
      {
        nudge: "The door shuts when you step off. So go through it before you step off.",
        tell: "Stand on the scale, shoot a door through the opening onto the far wall, open the other beside you, and walk in.",
      },
    ],
  },
  Ascent: {
    intro: [
      "Three platforms, up and down, never the same height for long. We call that a career path.",
    ],
    steps: [
      {
        until: ["btn"],
        nudge:
          "Step across when two platforms pass each other. There's a parcel up there, on a high shelf.",
        tell: "Ride each platform until it meets the next one, and step over. One door on the light wall up there, the other above the shelf. Walk through, and bring the parcel down to the scale.",
      },
      {
        until: ["k"],
        nudge: "A spark, and a bowl that faces a light panel above the door.",
        tell: "One door where the spark hits. The other on the light panel high above the door you came in by.",
      },
      {
        nudge: "The lift plate is ready.",
        tell: "Stand on the plate, ride it up, and take the exit.",
      },
    ],
  },
  Rush: {
    intro: [
      "Halfway through the training. Between us, they're closing this branch. You may be the last courier I train.",
      "So let's do it properly. Mind the curtain up there. Customs also works in mid-air.",
    ],
    steps: [
      {
        until: ["a"],
        nudge: "Over the glass, not through it. One fall won't carry you that far. Two might.",
        tell: "Fall into a floor door, and fly out of the wall behind you. While you're in the air, open the floor door again, right where you'll come down. The second time, you're fast enough.",
      },
      {
        until: ["c1"],
        nudge: "The first spark hits a light panel. Its bowl faces another one.",
        tell: "One door where the first spark hits. The other on the light panel straight across from the bowl in the wall.",
      },
      {
        until: ["c2"],
        nudge:
          "One spark down. The other bowl is on the ceiling, so the spark has to come from below.",
        tell: "Catch the second spark with one door, and open the other on the floor straight under the ceiling bowl.",
      },
      {
        nudge: "The bell up here opens the door down there. Quick feet. Then it's a long ride.",
        tell: "Ring the bell on the balcony, drop down, and run out through the door. Board the ferry and stay on until the lift.",
      },
    ],
  },
  Gauntlet: {
    intro: [
      "Ah. The franking machines. They stamp anything that moves, very hard, many times a second.",
      "They can't see behind themselves. And they fall over if you're rude to them.",
    ],
    steps: [
      {
        until: ["b1"],
        nudge: "It watches the doorway, not the ceiling. A parcel could arrive from there.",
        tell: "Aim through the window. One door on the ceiling above the machine, one on your floor. Drop a parcel in, then follow it and use the scale.",
      },
      {
        until: ["b4"],
        nudge:
          "Always arrive from behind. You can pick the machines up, if you're polite about it. The caged one you can only hide from.",
        tell: "Open a door on the wall behind each machine, lift it, and drop it in the wax. Crouch behind the low cover past the cage. At the end, bring the alcove's parcel to the scale.",
      },
      OUT,
    ],
  },
  Keeper: {
    intro: [
      "This parcel is special. Red tape, no return address. Please keep it with you the whole way.",
      "It's been here longer than I have.",
    ],
    steps: [
      {
        until: ["cA"],
        nudge: "It makes a decent step. And, held up in front of you, a decent shield.",
        tell: "Stand on the parcel to climb into the hall, then pick it up. Hold it in front of you against the spark. At the far end, step aside and let the spark fly back to its bowl.",
      },
      {
        until: ["bB"],
        nudge: "The plates are moving. Up is good.",
        tell: "Ride the three plates up with the parcel, drop in behind the glass, and put it on the scale.",
      },
      {
        until: ["cB"],
        nudge: "Another spark is awake. One more bowl.",
        tell: "One door where the new spark hits, the other on the light panel facing the bowl. Then take the parcel along.",
      },
      {
        until: ["inc"],
        nudge: "That chute goes to the town outside. Forty years late, but it goes out today.",
        tell: "Drop the red parcel into the glowing chute. Somebody out there is still waiting for it.",
      },
      OUT,
    ],
  },
  Summit: {
    intro: ["This is the hard one. Nobody has finished it on a Friday. It's Friday."],
    steps: [
      {
        until: ["sw"],
        nudge: "Start with a long fall. You know what a long fall is good for.",
        tell: "Fall from the high ledge into a floor door and fly over the wax. Then ring the bell and run into the booth.",
      },
      {
        until: ["cC"],
        nudge: "Four machines, one spark. Look through the window at what's above them.",
        tell: "Stay in the booth. Keep one door where the spark hits, and move the other over each machine's head. The last panel is above the bowl in the floor.",
      },
      {
        until: ["b"],
        nudge: "Ferry's running. There's a parcel on the far side, and a scale on this one.",
        tell: "Ride across, take the parcel, ride back, and set it on the scale by the exit.",
      },
      OUT,
    ],
  },
  Last: {
    intro: [
      "Last exercise. After this you're a courier, for what it's worth this week.",
      "The pipe is low. Duck.",
    ],
    steps: [
      {
        until: ["c"],
        nudge: "Wake the ferry first.",
        tell: "One door where the spark hits, the other facing the bowl.",
      },
      {
        until: ["sw"],
        nudge: "There's a bell on the corner platform. The ferry waits there, but not for long.",
        tell: "Ride out, crouch under the pipe, hop to the corner platform, ring the bell, and hop back on.",
      },
      {
        nudge: "The exit is open and the clock is running. You can open doors while you ride.",
        tell: "From the ferry, open one door on the light wall behind the exit ledge, and one on the wall you pass. Step off into it, then jump the last gap.",
      },
    ],
  },
  Breakout: {
    intro: [
      "Courier? They've locked the front. Closing time, permanently. Take the back corridors, I'll keep the lights on.",
      "I have a letter here. I never had anyone to send it with. I put it in your bag this morning.",
    ],
    steps: [
      {
        until: ["out"],
        nudge:
          "That ferry runs into the old furnace, for post nobody collected. There's a way out just above it.",
        tell: "One door on the light panel above the furnace. The other on the light wall that you pass on the way. Step through it before the fire.",
      },
      {
        nudge: "Nothing back here was meant for people. The light tiles still work, though.",
        tell: "Drop from the catwalk into a door on the low island, and fly out of a high one over the wax. Wait for each piston to pull back, then go. Ride the last one up.",
      },
    ],
  },
  Overrun: {
    intro: [
      "Nearly outside. There are two machines and an airmail cannon in the way. The cannon isn't clever, but it is punctual.",
    ],
    steps: [
      {
        until: ["glass"],
        nudge:
          "Parcels from above, heads down by the low wall. And if the cannon wants to post something, give it a door.",
        tell: "Open one door high up, facing the control room glass, and one behind you. Stand in front of it, wait until the cannon fires, and step aside.",
      },
      {
        nudge: "That's the last door in the building. Go on.",
        tell: "Through the door, into the lift. All the way up.",
      },
    ],
  },
};

const asides: Script["asides"] = {
  died: [
    "Returned to sender.",
    "That's all right. The first few hundred don't count.",
    "Posted back in one piece. Mostly.",
    "I've marked that as a rehearsal.",
  ],
  flung: [
    "Express delivery.",
    "I felt that from here.",
    "Very good. Slightly illegal, but very good.",
  ],
  portal: ["There. You just folded a building. Don't let it change you."],
};

const ending = [
  "That's daylight. I've only read about it.",
  "The letter's for whoever lives at the first house you find. It says hello, from Odile. That's all it says.",
  "Thank you, courier. Delivery complete.",
];

export const foldaway: Script = { levels, asides, ending };
