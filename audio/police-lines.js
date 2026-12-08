// The police script: every line the two characters can say. Shared by the game
// (audio/police-voice.js) and the clip generator (tools/gen-police-voice.mjs).
//
// Edit freely, then run `node tools/gen-police-voice.mjs`: it records only lines
// that are new or whose text changed. Add new lines at the END of a group, so
// the lines before it keep their ids (and their recordings).
//
//   who     : 'weasley' (dispatcher, female), 'mcgregor' (officer, male) or 'khabib' (his
//             partner in the car, male); set by the group's
//             name, or per line as [who, text] in the scenes
//   channel : 'radio'   = heard over the car radio (crackly, narrow)
//             'speaker' = the roof loudspeaker (loud, megaphone)
//             'cabin'   = inside the car, McGregor and Khabib talking (clean, close)
//   group   : what the game asks for. police.say('weasley.backup') picks a random
//             line from that group; police.say('weasley') picks from all of hers.
//   id      : made from the group and position, e.g. weasley-backup-2 -> audio/voice/weasley-backup-2.wav
export const VOICES = {
  weasley:  { name: 'Weasley',  speaker: 'priya', pace: 1.1, pitch: 0 },    // dispatcher (female)
  mcgregor: { name: 'McGregor', speaker: 'rohan', pace: 1.0, pitch: -0.1 }, // officer (male)
  khabib:   { name: 'Khabib',   speaker: 'aditya', pace: 1.0, pitch: 0 },  // McGregor's partner in the car (male)
};

const SCRIPT = {
  // ---------------- Weasley, dispatcher, on the radio ----------------
  'weasley.shift': ['radio', [            // reply when the engine starts
    'Copy, McGregor. Unit seven logged on. Have a safe shift.',
    'Evening, unit seven. Quiet night so far. Stay sharp.',
    'Copy that. Unit seven is on patrol.',
  ]],
  'weasley.pursuit': ['radio', [          // pursuit approved
    'Weasley to McGregor. Unit seven, you are cleared for pursuit.',
    'All units, Nightfang is in pursuit on the coastal bridge. Requesting backup.',
    'Copy that, Nightfang. Air support is on the way. Keep visual contact.',
    'All units, unit seven in pursuit. Clear the channel.',
    'Copy, McGregor. You are cleared. Use caution, the roads are wet.',
  ]],
  'weasley.backup': ['radio', [
    'Backup is two minutes out, McGregor.',
    'Unit nine and unit twelve are responding to your location.',
    'Air support is overhead. They have eyes on the suspect.',
  ]],
  'weasley.roadblock': ['radio', [
    'Roadblock in place at the north end of the bridge.',
    'Ten four, Nightfang. Spike strips are ready.',
    'Roadblock is set at the toll plaza. Push him towards it.',
  ]],
  'weasley.update': ['radio', [           // news about the suspect
    'Suspect vehicle is a black sports car, heading north at high speed.',
    'Plates come back stolen. Suspect is considered dangerous.',
    'Suspect has turned south, towards the harbour.',
    'Suspect is heading east on the highway.',
    'Suspect has taken the exit ramp. Repeat, exit ramp.',
  ]],
  'weasley.lost': ['radio', [             // reply when McGregor loses the suspect
    'Copy, suspect lost. All units, set up a perimeter.',
    'Air support is searching the area. Hold your position.',
    'Last seen near the north end of the bridge. Keep looking.',
  ]],
  'weasley.clear': ['radio', [            // pursuit over
    'Nightfang, pursuit ended. Return to patrol.',
    'Copy, McGregor. Suspect in custody. Good work, unit seven.',
    'Good job, McGregor. Bring him in.',
  ]],
  'weasley.check': ['radio', [            // status check
    'McGregor, this is Weasley. What is your location? Over.',
    'Unit seven, status check. Are you all right?',
    'McGregor, you went quiet. Respond, over.',
  ]],
  'weasley.crash': ['radio', [
    'Unit seven, we have a report of a crash. Are you hurt?',
    'Ambulance is on the way, McGregor. Hang in there.',
  ]],
  'weasley.speeding': ['radio', [         // a speeder to chase
    'McGregor, a car just went past the camera at two hundred kilometres an hour.',
    'Speeder reported on the bridge, heading your way.',
  ]],
  'weasley.chatter': ['radio', [          // background radio
    'Be advised, heavy rain and high winds on the bridge. Drive safe.',
    'Reminder, all units. The speed cameras on the bridge are down tonight.',
    'Unit four, the coffee is on you tonight. Over.',
    'Lightning has knocked out the street lights on the coast road. Be careful.',
    'All units, a red truck was reported stolen from the docks.',
  ]],
  'weasley.ack': ['radio', [              // short replies
    'Copy that.',
    'Ten four, McGregor.',
    'Understood. Stand by.',
    'Roger, unit seven.',
  ]],

  // ---------------- McGregor, officer, on the radio ----------------
  'mcgregor.shift': ['radio', [           // engine start
    'Weasley, this is McGregor. Unit seven is on patrol.',
    'Control, unit seven, starting my shift.',
    'McGregor here. Engine running, heading out now.',
  ]],
  'mcgregor.pursuit': ['radio', [         // siren on
    'Control, unit seven in pursuit of a black sports car!',
    'Weasley, I am in pursuit, heading north on the bridge!',
    'Suspect is not stopping. Starting pursuit!',
  ]],
  'mcgregor.backup': ['radio', [
    'I need backup on the bridge, now!',
    'Requesting backup and air support!',
    'Send everyone you have. He is fast!',
  ]],
  'mcgregor.update': ['radio', [
    'He is doing over two hundred! Still on him!',
    'Suspect just ran a red light!',
    'He is weaving through traffic. Staying with him.',
    'Suspect turned off the main road!',
  ]],
  'mcgregor.lost': ['radio', [
    'I have lost him. Repeat, I have lost visual.',
    'He is gone. Lost him in the rain.',
    'No sign of the suspect. Searching the area.',
  ]],
  'mcgregor.stopped': ['radio', [         // siren off
    'Suspect has stopped. Approaching the vehicle.',
    'Got him. Suspect is in custody.',
    'Pursuit over. Suspect pulled over.',
  ]],
  'mcgregor.status': ['radio', [          // answers a status check
    'McGregor here. I am fine. Over.',
    'All good, Weasley. Just the storm.',
  ]],
  'mcgregor.crash': ['radio', [
    'I have crashed! I am okay, but the car is damaged.',
    'Unit seven, I am off the road. Need assistance.',
  ]],
  'mcgregor.ack': ['radio', [
    'Copy, Weasley.',
    'Ten four.',
    'Roger that.',
    'Understood. On my way.',
  ]],

  // ---------------- McGregor on the roof loudspeaker ----------------
  'speaker.pullover': ['speaker', [
    'Police! Pull over to the left, now!',
    'Driver of the black car, stop your vehicle immediately!',
    'This is Officer McGregor. Final warning. Pull over!',
    'Slow down and pull over!',
  ]],
  'speaker.arrest': ['speaker', [
    'Turn off your engine and show me your hands!',
    'Step out of the vehicle. Slowly!',
    'Stay in your vehicle!',
    'Hands on the steering wheel!',
    'Get out of the car with your hands up!',
    'Keep your hands where I can see them!',
    'Police! Do not move!',
    'You are under arrest!',
  ]],
  'speaker.traffic': ['speaker', [
    'Clear the road! Emergency vehicle coming through!',
    'Move aside! Let us through!',
  ]],

  // ---------------- interruptions and payoffs ----------------
  'mcgregor.interrupt': ['cabin', [       // siren goes on in the middle of a chit-chat (said to Khabib)
    'Hold my chai, Khabib! We have got a runner!',
    'Not now! My tea is still hot!',
    'Khabib, save my pakora!',
  ]],
  'khabib.interrupt': ['cabin', [         // Khabib's reaction
    'My pakoras! Watch the road, brother!',
    'Go, go, go! I will hold the tea!',
    'Every time. Every time we open the flask!',
  ]],
  'weasley.reward': ['radio', [           // sometimes, after the all clear
    'Nice work, McGregor. Your pakoras are waiting. Well, one of them.',
    'Chai is ready when you are back, hero.',
    'Unit four ate your pakora. I tried to stop him. I did not try very hard.',
  ]],

  // ---------------- patrol chit-chat: whole scenes, played in order ----------------
  // Each line is [who, text] or [who, text, channel]. McGregor and Khabib talk in the
  // car ('cabin'); Weasley is always on the radio; McGregor answers her with 'radio'.
  // police.scene('tea') plays scene.tea from start to end.
  'scene.tea': ['cabin', [
    ['mcgregor', 'Khabib, tell me you brought the flask.'],
    ['khabib', 'Masala chai, brother. Extra ginger, extra cardamom.'],
    ['mcgregor', 'Extra ginger? You are a hero. Pour me a cup.'],
    ['khabib', 'Careful. Last time you spilled it on the radio.'],
    ['mcgregor', 'The radio was cold. It needed the tea more than me.'],
    ['khabib', 'Every night, the same excuse.'],
  ]],
  'scene.pakora': ['cabin', [
    ['khabib', 'My mother sent pakoras tonight. Onion and chilli.'],
    ['mcgregor', 'Khabib. Why are you only telling me now?'],
    ['khabib', 'Because last time you ate all of them before the first call.'],
    ['mcgregor', 'That was strategy. A hungry officer is a dangerous officer.'],
    ['weasley', 'Unit seven, I can hear you two talking about pakoras. Save me one.'],
    ['khabib', 'Sorry, Weasley. McGregor already has three in his mouth.'],
  ]],
  'scene.rain': ['cabin', [
    ['mcgregor', 'You know, this rain is perfect pakora weather.'],
    ['khabib', 'Everything is pakora weather for you, McGregor.'],
    ['mcgregor', 'Rain, tea and pakora. The holy trinity.'],
    ['khabib', 'I thought the holy trinity was paperwork, coffee and overtime.'],
    ['mcgregor', 'No, Khabib. That is the unholy trinity.'],
  ]],
  'scene.samosa': ['cabin', [
    ['mcgregor', 'Khabib, serious question. Samosa or pakora?'],
    ['khabib', 'Is this a test? Pakora. Always pakora.'],
    ['mcgregor', 'Wrong. A samosa has structure. A samosa has a plan.'],
    ['khabib', 'A pakora has freedom. Every single one is different.'],
    ['mcgregor', 'That is the most beautiful thing you have ever said, Khabib.'],
    ['khabib', 'Eyes on the road, McGregor.'],
  ]],
  'scene.chaistall': ['cabin', [
    ['mcgregor', 'There is a chai stall still open at the end of the bridge.'],
    ['khabib', 'In this storm? That man is braver than half the force.'],
    ['mcgregor', 'He just waved at me. I think he knows me.'],
    ['khabib', 'Everyone knows you. You have a loyalty card at every chai stall in the city.'],
    ['mcgregor', 'Ten stamps and the eleventh cup is free. That is just good policing.'],
  ]],
  'scene.monkey': ['cabin', [             // the crazy one
    ['weasley', 'McGregor, strange call. A man says a monkey stole his pakoras on the bridge.'],
    ['mcgregor', 'A monkey. On the bridge. In a storm.', 'radio'],
    ['weasley', 'He says the monkey was wearing a tiny yellow raincoat.'],
    ['khabib', 'Ask her if the suspect is armed.'],
    ['mcgregor', 'Is the suspect armed?', 'radio'],
    ['weasley', 'Only with pakoras.'],
    ['mcgregor', 'Copy. Keeping an eye out for a very well dressed monkey.', 'radio'],
    ['weasley', 'Update. The monkey has been seen at the chai stall. He ordered a cup.'],
    ['khabib', 'McGregor, I think I respect this monkey.'],
  ]],
  'scene.ghost': ['cabin', [              // the other crazy one
    ['weasley', 'McGregor, the lighthouse keeper called again. He says the ghost is back.'],
    ['mcgregor', 'The ghost who steals biscuits?', 'radio'],
    ['weasley', 'Same ghost. This time he took the whole packet. And the tea bags.'],
    ['khabib', 'That is not a ghost. That is unit four.'],
    ['mcgregor', 'Khabib says it is unit four.', 'radio'],
    ['weasley', 'Unit four, please respond. Unit four? Very suspicious silence.'],
  ]],
};
export const SCENES = Object.keys(SCRIPT).filter((g) => g.startsWith('scene.')).map((g) => g.slice(6));

export const LINES = Object.entries(SCRIPT).flatMap(([group, [channel, texts]]) =>
  texts.map((entry, i) => {
    const byName = ['weasley', 'khabib'].find((w) => group.startsWith(w)) ?? 'mcgregor';
    const [who, text, ch] = Array.isArray(entry) ? entry : [byName, entry];
    return { id: `${group.replace('.', '-')}-${i + 1}`, group, text, who,
      channel: ch ?? (who === 'weasley' ? 'radio' : channel) };
  }));
