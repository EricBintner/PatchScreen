/**
 * What it takes to connect a synth, in the order a reader has to decide it.
 *
 * The drawings show one cable from synth to computer, which is the idea and not the parts list:
 * a computer has no MIDI socket, so a synth reaches it over its own USB port or through a USB
 * MIDI interface. Reading patches back needs both directions, and the long messages that carry
 * them (SysEx) are the ones bargain USB MIDI cables are known to drop.
 */
export const REQUIREMENTS = [
  {
    id: 'usb',
    term: 'A synth with USB MIDI',
    description: 'A USB cable to your computer. Nothing else.',
  },
  {
    id: 'din',
    term: 'A synth with 5-pin MIDI sockets',
    description:
      'A USB MIDI interface, with both MIDI In and MIDI Out connected. PatchScreen reads patches back from the synth, so it needs both directions.',
  },
  {
    id: 'interface',
    term: 'Which interface',
    description:
      'Any name-brand one, or the MIDI sockets on your audio interface. Very cheap unbranded USB MIDI cables often drop data from the long messages used to read patches.',
  },
];
