// Playable classes. Stats: hp, stamina, speed (m/s), armor (damage reduction 0..1).
// Attacks: cost (stamina), dmg, poise, range (melee reach), clips (animation names, cycled).
// Optional: projectile {speed, size, color, homing, count}, lunge (forward dash speed).
// Traits: lifesteal (fraction of damage healed), backstab (damage multiplier from behind), revive (once).
//
// Balance targets (so every class beats the boss in a similar time with similar risk):
// - Effective HP (hp / (1 - armor)) ~115-135 for melee, ~95-105 for ranged (they take fewer hits).
// - Melee pays for close-range risk with damage; ranged pays for safety with lower damage per stamina.
// - Full listed stamina costs apply; rolls always leave a vulnerable recovery window.
// - Sturdier classes get weaker rolls (shorter i-frames, higher cost); fragile classes get better rolls.

export const CLASSES = {
    knight: {
      name: 'Knight',
      desc: 'A wandering knight in moonlit steel. Balanced offense, defense and a reliable roll.',
      trait: 'Bulwark: takes 15% less damage. Oathbound: a perfect dodge readies a riposte that hits 60% harder.',
      story: 'Once sworn to a king who no longer breathes, he was cast out for refusing to burn a village. Now he walks the dark rooms alone, seeking an oath worth dying for.',
      model: 'assets/models/Meshy_AI_ps2_knight_rigged_compact_20261114_animated_mixamo_All_animation.glb',
      animSource: 'assets/models/blue-knight.glb', // borrow the original knight's animations
      extraClips: ['Sword_Block', 'OverhandThrow'], // Bulwark raises the guard; Shield Throw is a full overhand hurl
      weapon: 'assets/models/ps2_dark_sword_low_mb.glb', weaponH: 1.2, grip: 0.2,
      height: 1.8, hp: 110, stamina: 110, speed: 7.5, armor: 0.15, atkSpeed: 0.95, // EHP 129, steady swings
      // Oathbound: a roll that a blow passes through readies a counter (the next melee hit within the window)
      counter: { mul: 1.6, window: 1.6 },
      dodge: { speed: 11, time: 0.45, iframes: 0.23, cost: 18 },
      light: { cost: 14, dmg: 33, poise: 14, range: 2.9, clips: ['Sword_Regular_A', 'Sword_Regular_B'] }, // the riposte does the heavy lifting
      heavy: { cost: 28, dmg: 82, poise: 42, range: 3.3, clips: ['Sword_Attack'] },
      // Ultimate (F): three pillars of holy moonfire crash down on the boss while a sacred aegis shields him
      ult: { type: 'judgment', name: 'Oath of Judgment', active: 6, desc: 'Three pillars of moonfire smite the foe; a holy aegis halves damage taken.', clip: 'Sword_Attack' },
      ability: { type: 'bulwark', name: 'Bulwark', time: 1.0, cooldown: 6 }, // E: raise the guard; a block readies the riposte
      bars: { vigor: 3, might: 3, agility: 3 },
    },
    samurai: {
      name: 'Samurai',
      desc: 'A masked ronin. Lightning-fast katana chains; heavy is a dashing iaijutsu strike.',
      trait: 'Flow: every clean hit quickens his blade (up to 30% faster); a hit taken breaks the Flow. Iai Dash: the heavy lunges with brief invincibility.',
      story: 'His master was slain by the Warden before his eyes. He tore off his family crest, took up the mask, and swore his blade would not rest in its sheath until the debt is paid in ash.',
      model: 'assets/models/ps2_ronin_samurai_rigged.glb',
      animSource: 'assets/models/samurai-rig2.glb', // borrow the original samurai's animations
      weapon: 'assets/models/ps2_ronin_katana_game.glb', weaponH: 1.1, grip: 0.18, doubleJump: true,
      height: 1.8, hp: 100, stamina: 130, speed: 8.0, armor: 0.05, atkSpeed: 1.2, // EHP 105, fastest blade, deep stamina
      flow: { max: 5, per: 0.06, hold: 3 }, // +6% swing speed per stack; stacks fade one at a time after 3 s
      dodge: { speed: 12, time: 0.42, iframes: 0.25, cost: 15 },
      light: { cost: 10, dmg: 23, poise: 9, range: 3.0, clips: ['Sword_Regular_A', 'Sword_Regular_B'] },
      heavy: { cost: 28, dmg: 68, poise: 34, range: 3.4, clips: ['Sword_Dash', 'Sword_Attack'], lunge: 16 },
      // Ultimate (F): time stops, he blinks around the boss carving seven cuts, then reappears behind him
      ult: { type: 'cuts', name: 'Thousand Petal Cut', active: 2.1, desc: 'Time halts as he blinks around the foe for seven lightning cuts.', clip: 'Sword_Dash' },
      ability: { type: 'iai', name: 'Iai Counter', time: 0.9, cooldown: 8, dmg: 62, poise: 38, reach: 8 }, // E: struck in the stance, he cuts back
      bars: { vigor: 2, might: 3, agility: 5 },
    },
    mage: {
      name: 'Mage',
      desc: 'A star-touched sorcerer. Fires arcane bolts from range; heavy hurls a devastating orb.',
      trait: 'Arcane Echo: every third bolt splits into three. A larger stamina pool fuels his spells.',
      story: 'He read the forbidden star-charts and saw the night sky going out, one light at a time. The trail of dying stars leads here, to the throne of the Fallen Knight.',
      model: 'assets/models/Meshy_AI_ps2_mage_rigged_20261114_animated_mixamo_All_animation.glb',
      animSource: 'assets/models/mage-rig.glb', // borrow the original mage's animations
      weapon: 'assets/models/Meshy_AI_ps2_staff_game_ready_1114115447_texture.glb', weaponH: 1.7, grip: 0.62, gripAim: [0, 1, 0.3],
      height: 1.8, hp: 95, stamina: 120, speed: 7.5, armor: 0, echoEvery: 3, // EHP 95, safe at range
      dodge: { speed: 11, time: 0.45, iframes: 0.23, cost: 20 },
      light: { cost: 15, dmg: 19, poise: 6, range: 0, clips: ['Spell_Simple_Shoot'], projectile: { speed: 32, size: 0.22, color: 0x7fb8ff, homing: 0.65, count: 1 } }, // was 24 dmg, 0.9 homing: too strong
      heavy: { cost: 36, dmg: 70, poise: 30, range: 0, clips: ['OverhandThrow'], projectile: { speed: 17, size: 0.55, color: 0xa070ff, homing: 2.0, count: 1, look: 'void' } },
      // Ultimate (F): pulls dying stars from the sky in a meteor storm around the boss
      ult: { type: 'starfall', name: 'Starfall', active: 3.5, desc: 'Calls a storm of dying stars down upon the foe.', clip: 'Spell_Simple_Enter' },
      ability: { type: 'blink', name: 'Blink', dist: 7, cooldown: 4.5 }, // E: teleport the way you are moving
      bars: { vigor: 2, might: 3, agility: 3 },
    },
    necromancer: {
      name: 'Necromancer',
      desc: 'A grave-whisperer with a bone scythe. Hurls bone shards and raises skeleton thralls to fight beside him.',
      trait: 'Soul Siphon: thrall hits heal you a little.',
      story: 'Exiled from the cathedral for speaking with the dead, he found the dead had much to say. They whisper of a warden who steals their souls, and they beg him for revenge.',
      model: 'assets/models/ps2_necromancer_rigged.glb',
      animSource: 'assets/models/necromancer-rig2.glb', // borrow the original necromancer's animations
      weapon: 'assets/models/ps2_scythe_game_ready.glb', weaponH: 1.9, grip: 0.55, gripAim: [0, 1, 0.3],
      height: 1.8, hp: 115, stamina: 110, speed: 7.3, armor: 0, // EHP 115 + thrall healing
      dodge: { speed: 11, time: 0.45, iframes: 0.23, cost: 20 },
      // Light: a straight, fast bone shard (barely homes, so you have to aim)
      light: { cost: 14, dmg: 20, poise: 6, range: 0, clips: ['Spell_Simple_Shoot'], projectile: { speed: 30, size: 0.18, color: 0x5fffd0, homing: 0.5, count: 1, look: 'soul' } },
      // Heavy: raise 2 skeleton thralls (max 5 alive, they crumble after a while or when caught in the boss's attacks)
      heavy: { cost: 42, dmg: 0, poise: 0, range: 0, clips: ['Spell_Simple_Enter'], minDuration: 0.85,
        summon: { model: 'assets/models/class-skeleton.glb', count: 2, max: 5, life: 15, dmg: 14, poise: 6, toughness: 5, rate: 1.1, speed: 7.5, height: 1.25, heal: 1.2 } },
      // Ultimate (F): the grave opens - a full legion of thralls rises and a soul-drain tears life from the boss
      ult: { type: 'legion', name: 'Legion of the Grave', active: 8, desc: 'Raises ten spectral thralls for 8s, on top of the ones you have, and siphons the foe\'s soul to heal you.', clip: 'Spell_Simple_Enter' },
      ability: { type: 'burst', name: 'Corpse Burst', cooldown: 5, radius: 3.4, dmg: 30, poise: 14, heal: 0.04 }, // E: detonate the thralls
      bars: { vigor: 2, might: 3, agility: 3 },
    },
    golem: {
      name: 'Golem',
      desc: 'Living rune-stone. Crushing fists and immense toughness, but a slow, heavy roll.',
      trait: 'Stoneskin: takes 25% less damage.',
      story: 'Carved a thousand years ago to guard a temple long since fallen, it woke to silence and rubble. The runes on its chest still burn with a single command: destroy the one who broke the seal.',
      model: 'assets/models/Meshy_AI_ps2_dark_golem_rigged_20261114_animated_mixamo_All_animation.glb',
      animSource: 'assets/models/golem-rig2.glb', refPose: ['Walk', 'Walking'], // borrow the original golem's animations (T-pose skin)
      previewIdle: { src: 'assets/models/golem-rig2.glb', clip: 'Crouch_Idle_Loop' }, // a hulking crouch on the select screen
      squareUp: { Hips: 0.2, Spine: 0.34 }, // his borrowed animations leave the torso turned right: square it to his front
      ball: 'assets/models/ps2_dark_boulder_ball.glb', // what he turns into for the rolling heavy
      // Hold Space: roll around as a boulder, faster, with light contact damage
      ballForm: { holdTime: 0.2, speedMul: 1.35, dmg: 8, poise: 3, cooldown: 0.9 },
      weapon: null,
      height: 2.6, hp: 120, stamina: 105, speed: 6.6, armor: 0.25, atkSpeed: 0.85, // EHP 160, slowest but hardest hits
      dodge: { speed: 9.5, time: 0.48, iframes: 0.20, cost: 24 },
      light: { cost: 18, dmg: 58, poise: 24, range: 3.2, clips: ['Punch_Jab', 'Punch_Cross'] }, // was 48 / 18: too weak
      // Heavy: curls into a boulder and rolls where he is aimed. A big committed move: 4 s cooldown, a slow
      // unroll to punish, and it only steers toward the boss when launched at him. (Was 95 dmg / 55 poise /
      // 32 stamina, always homing and spammable: two charges staggered a boss for a free critical.)
      heavy: { cost: 42, dmg: 82, poise: 40, range: 0, clips: [], roll: { speed: 16, time: 0.8, tuck: 0.25, unroll: 0.55, cooldown: 4, steer: 1.5 } },
      // Ultimate (F): slams the earth three times sending out quakes; runes harden his stone skin
      ult: { type: 'quake', name: 'Earthshatter', active: 6, desc: 'Three seismic slams crack the arena; runes harden his skin for 6s.', clip: 'Punch_Cross' },
      ability: { type: 'tremor', name: 'Tremor', cooldown: 7, radius: 5.5, dmg: 44, poise: 55 }, // E: a stomp that rocks him
      bars: { vigor: 5, might: 3, agility: 1 },
    },
    fairy: {
      name: 'Fairy',
      desc: 'A tiny moonlit sprite who fights from afar. Flings glittering pixie dust and lobs blooming fae-seeds that burst into healing sparkles.',
      trait: 'Glimmer: a nimble roll with a brief invulnerable window. Bloom bursts heal her.',
      story: 'The last light of a forest the Warden burned to ash. Small as she is, she carries the fury of every flower, every firefly and every song he silenced.',
      model: 'assets/models/ps2_multicolor_fairy_rigged.glb',
      animSource: 'assets/models/fairy-rig.glb', // borrow the original fairy's animations
      weapon: 'assets/models/ps2_fairy_staff_game_.glb', weaponH: 1.05, grip: 0.38, gripAim: [0, 1, 0.3], float: { time: 1.2, lift: 2.2 },
      height: 1.25, hp: 82, stamina: 120, speed: 8.4, armor: 0, // EHP 82, tiny + best roll
      dodge: { speed: 13, time: 0.4, iframes: 0.26, cost: 13 },
      // Light: Pixie Dust - a fan of three glittering motes that swirl in on the foe
      light: { cost: 14, dmg: 7, poise: 2, range: 0, clips: ['Spell_Simple_Shoot'], projectile: { speed: 26, size: 0.13, color: 0xffb8f4, homing: 3.2, count: 3, dust: [0xffb8f4, 0xbfe8ff, 0xfff3a0] } },
      // Heavy: Fae Bloom - lobs a glowing seed that bursts into a blossom of pixie dust, hitting around the foe and healing her
      heavy: { cost: 38, dmg: 58, poise: 28, range: 0, clips: ['OverhandThrow'], projectile: { speed: 15, size: 0.42, color: 0xff8af0, homing: 2.4, count: 1, dust: [0xff8af0, 0xfff3a0, 0xa8ffe0], bloom: { radius: 3.5, heal: 0.06 } } },
      // Ultimate (F): sings a lullaby - the foe slumbers while a rain of falling fairy-stars pelts him
      ult: { type: 'lullaby', name: 'Faerie Lullaby', active: 4, desc: 'Puts the foe to sleep for 4s, heals 30%, and rains glittering fairy-stars on him. Hits on a sleeper deal +25%.', clip: 'Spell_Simple_Enter' },
      ability: { type: 'well', name: 'Moonwell', cooldown: 16, radius: 3, rate: 0.03, time: 5 }, // E: a circle that heals 3%/s
      bars: { vigor: 1, might: 3, agility: 5 },
    },
    shade: { // the Ghoul (formerly the Ashen Widow; key kept for saves)
      name: 'Ghoul',
      desc: 'A starved thing from the burial pits that hunts the living. Quick raking claws up close, bolts of stolen blood hurled at range, and a dodge that bursts into a red mist.',
      trait: 'Blood Mark: a blood bolt that lands marks the foe; your next blow on a marked foe is a backstab. Backstabs deal 80% more.',
      story: 'They buried her in the plague pits with a hundred others and shovelled lime over the lot. She clawed her way out alone, three winters later, and she has been hungry ever since. She can smell the masters of the Dark Rooms from the pits, and they smell like a feast.',
      model: 'assets/models/ps2_ghoul_rigged.glb',
      baseRim: [0xc84050, 0.3], // a blood-red edge on the grey skin
      animSource: 'assets/models/samurai-rig2.glb', // jumps, hit reactions, drinking and death from the shared set
      // Her fighting clips (made on the Ashen Widow's rig, the same Meshy skeleton): a crouched stance, a lunging
      // rake, a close reverse rake, an overhand throw and a forward-leaning sprint, retargeted onto the Ghoul
      extraAnims: {
        src: 'assets/models/ps2_shade_moves.glb',
        map: {
          Combat_Stance: 'Idle', Lean_Forward_Sprint_inplace: 'Run',
          Thrust_Slash: ['Shade_Stab', 0.35, 1.25], Elbow_Strike: ['Shade_Cut', 0.8, 1.75], Over_Shoulder_Throw: ['Shade_Throw', 2.85, 4.1],
        },
        flatYaw: ['Shade_Throw'], // the throw spins her right round: keep her facing the target
        unwindYaw: ['Shade_Stab', 'Shade_Cut'],
        // Her own clip, made on the Ghoul's rig: the Blood Siphon channel (braced, straining, shuddering)
        also: [{ src: 'assets/models/ps2_ghoul_moves.glb', map: { Ghoul_Channel: 'Ghoul_Channel' }, native: true }],
        pinHips: ['Ghoul_Channel'], // she braces back a little: the body stays where she planted it
      },
      weapon: null, hitStyle: 'claw', hitColor: 0xe0182e, // her claws: blood-red rakes on every hit
      glowRecolor: [255, 40, 50], // her texture's green eye glow burns blood red, like her effects
      fxColors: [0xd0102a, 0x5a0410, 0xff5a68, 0x0a0204], // blood energy, clotted dark, a bright wet red, the grave
      height: 1.72, hp: 88, stamina: 125, speed: 8.6, armor: 0, atkSpeed: 1.5, backstab: 1.8, // EHP 88: lives by the dodge
      // Red Mist: she bursts into a cloud of blood for the dodge and reforms out of it
      dodge: { speed: 11.5, time: 0.42, iframes: 0.18, cost: 22, recover: 0.16, shadow: true },
      light: { cost: 8, dmg: 15, poise: 5, range: 2.6, clips: ['Shade_Stab', 'Shade_Cut'] },
      // Heavy: three bolts of blood energy in a tight fan; each that lands renews the mark
      heavy: { cost: 24, dmg: 16, poise: 7, range: 0, clips: ['Shade_Throw'],
        projectile: { speed: 36, size: 0.55, color: 0xd0102a, homing: 0.5, count: 3, spread: 0.11, look: 'blood', mark: 5 } },
      // Ultimate (F): Blood Siphon. A beam of blood energy from her hands that she aims with the camera (or that
      // holds on him when locked on): it tears at what it touches and she drinks back a share of it. She plants
      // her feet while it pours and cannot attack; a dodge cuts it short.
      // The pose is drawn in code over her walk (siphonPush in main.js): hands cupped at her hip to gather it, then both
      // palms thrust out along the beam, braced against its recoil. She can walk while it pours.
      ult: { type: 'siphon', name: 'Blood Siphon', active: 4.5, range: 24, radius: 1.3, dps: 75, poise: 3, heal: 0.45, slow: 0.6, push: { charge: 0.6 },
        desc: 'Gather blood energy at your hip, then thrust both palms out and pour it as a beam for 4.5s, steered with the camera. It tears at everything it touches and you drink back 45% of the damage as health. You can walk while it pours; dodging ends it early.' },
      ability: { type: 'strings', name: 'Carrion Leap', cooldown: 8, range: 16, mark: 5 }, // E: bursts into blood and drops on him from behind; he is marked
      bars: { vigor: 1, might: 2, agility: 5 },
    },
    riftblade: { // the Symbiote (key kept for saves)
      name: 'Symbiote',
      desc: 'A white-haired swordswoman whose right arm a living black parasite has already taken. A huge tendril-bound greatsword, a soaring leap that cuts down from the air, and tendrils that drag her onto her prey.',
      trait: 'Bound: the heavy is a soaring leap that slashes down from the air, hitting all around the landing; blows pass under her while she flies. Tendril (E) lashes out and reels her onto the boss (or drags small foes to her), and her next swing lands harder.',
      story: 'A knight of a burned order, left for dead in the ashes. Something old and hungry crawled into the wound and kept her heart beating. It has her right arm now, and a little more of her every night. They fight as one: she aims, it feeds.',
      model: 'assets/models/ps2_symbiote_anime_rigged.glb',
      previewPose: 'Sym_Pose', // the select screen: a poised stance of her own (no sword is held there)
      animSource: 'assets/models/blue-knight.glb', // jumps, rolls, hits, drinking and death from the shared set
      extraClips: ['Sword_Heavy_Combo'], // holdPose's source
      // She drags the greatsword, heavy, in both hands: bent forward and turned toward the blade under its weight,
      // both hands low at her right hip, the blade trailing behind her with its tip on the ground (her idle and her
      // run keep their own legs and breathing; `carry` places the hands and aims the blade in every frame: +X her
      // left, +Y up, +Z forward), and the tip throws sparks where it scrapes the ground (`drag`)
      holdPose: { from: 'Sword_Heavy_Combo', at: 3.7, arms: ['Right', 'Left'], bow: 24, turn: -38, lift: 14, steady: 0.9, drag: true,
        carry: { hand: [-0.22, -0.15, 0.23], blade: [-0.15, -0.45, -0.88] }, clips: ['Run', 'Sprint_Loop'] },
      // Her own set (Meshy text-to-motion on her rig), trimmed so each strike falls where the game deals damage
      extraAnims: {
        src: 'assets/models/ps2_symbiote_anime_moves.glb', native: true, // made on her own rig: played as authored
        map: {
          Sym_Leap: ['Oath_Verdict', 0.1, 2.0], Sym_Grab: ['Oath_Grab', 0.1, 1.4],
        },
        // Her greatsword set, animated in Blender on this rig (scripts/blender/symbiote_swings.py): the drag stance and
        // four chained cuts, both palms solved onto the handle in every frame
        also: [{ src: 'assets/models/ps2_symbiote_greatsword_moves_v3.glb', native: true, map: { GS_Cut: 'GS_Cut', GS_Back: 'GS_Back', GS_Reap: 'GS_Reap', GS_Slam: 'GS_Slam', GS_Idle: 'Idle' } }],
        flatHips: ['Oath_Verdict'], // the leap's height comes from the game's arc
        unwindYaw: ['Oath_Verdict'], // her swings pivot her round: start and end facing forward
        yawKeep: 0.45, // and twist her hips less than authored, so a swing never turns her back on the target
        pinHips: ['Oath_Verdict', 'Oath_Grab'], // these step far: the physics body owns where she stands
      },
      bakedGrip: ['Idle', 'GS_Cut', 'GS_Back', 'GS_Reap', 'GS_Slam'], // clips whose hands are already exactly on the handle
      // The living greatsword (Meshy): a black ooze blade wrapped in tendrils, crimson veins in the fuller
      weapon: 'assets/models/ps2_oathless_symbiote_blade.glb', weaponH: 2.2, grip: 0.42,
      twoHanded: { at: 0.2, radius: 0.028, mainRadius: 0.036, butt: 0.35, edge: true }, // the off hand closes on the long grip below the main hand (two-hand.js)
      baseRim: [0x8c9cd8, 0.35], // a cold moonlit edge so the black ooze reads at night
      fxColors: [0x9a9ab0, 0xd8dde8, 0x50505c, 0x050508], // the black parasite: pale steel, silver, slate, the dark
      fxForm: [0xff2a44, 0xd8dde8, 0xffc0c8, 0x200810], // Unbound: crimson, silver, pale rose, the dark
      height: 1.78, hp: 110, stamina: 120, speed: 7.8, armor: 0.08, atkSpeed: 1.15,
      dodge: { speed: 12, time: 0.43, iframes: 0.24, cost: 16 },
      // Down across from the right, down across from the left, a wide low reap, then a leaping overhead slam
      light: { cost: 14, dmg: 31, poise: 12, range: 4.0, clips: ['GS_Cut', 'GS_Back', 'GS_Reap', 'GS_Slam'], chain: 4, // the slam is the finisher
        span: { GS_Cut: 0.78, GS_Back: 0.78, GS_Reap: 0.88, GS_Slam: 1.2 }, // seconds of each clip that are the swing; the rest is follow-through, dropped if she acts or moves
        hitFracs: { GS_Cut: 0.46, GS_Back: 0.45, GS_Reap: 0.46, GS_Slam: 0.51 }, impact: { GS_Slam: 1.7 } },
      slashRoll: { GS_Cut: 0.8, GS_Back: -0.8, GS_Reap: 0.04, GS_Slam: 1.5 }, // trails follow each cut: one diagonal, the other, flat, overhead
      // Heavy: a long soaring leap, a crouch, up and over, then the blade brought down from the air
      heavy: { cost: 30, dmg: 90, poise: 50, range: 0, clips: ['Oath_Verdict'],
        leap: { height: 4.6, dist: 9, maxDist: 15, time: 0.9, recover: 0.26, radius: 3.8, crouch: 0.23, apex: 0.4, strikeFrac: 0.71 } },
      // E: Tendril. A living lash reels her onto the boss (a hit, i-frames on the way in, and her next swing
      // lands harder), or drags the nearest small foe to her; a miss recoils in 2 s
      ability: { type: 'tendril', name: 'Tendril', cooldown: 7, range: 17, dmg: 22, poise: 18, empower: 1.5, clip: 'Oath_Grab' },
      // Ultimate (F): Unbound. She gives in: the parasite swallows her whole (her symbiote form) for 8 s
      ult: { type: 'riftborn', name: 'Unbound', active: 8, dr: 0.25, glow: 0xff2a44, clip: 'GS_Slam',
        form: { model: 'assets/models/ps2_oathless_unbound_crest_rigged.glb', height: 2.15, own: true,
          weapon: 'assets/models/ps2_oathless_unbound_blade.glb', weaponH: 2.9, grip: 0.55, offHand: 0.36, gripRadius: 0.036, // the blade grows with her
          carry: { hand: [-0.24, -0.15, 0.25], blade: [-0.15, -0.45, -0.88] }, // her drag, sized for the form's bigger body
          prowl: { clips: ['Run', 'Sprint_Loop'], bob: 0.2, drop: 0.14, stride: 1.2, back: 0.14, lift: 0.6, lean: 26, roll: 7, pace: 0.8 }, // her run, low and level
          // her set, made on the form's own rig too (played as authored, not retargeted from her)
          clips: { src: 'assets/models/ps2_oathless_unbound_moves.glb', flatHips: ['Oath_Verdict'], map: {
            // her greatsword combo, stance and run are carried over from her; the leap and grab are the form's own
            Sym_Leap: ['Oath_Verdict', 0.1, 2.0], Sym_Grab: ['Oath_Grab', 0.1, 1.4] } } },
        desc: 'Let it in: the parasite swallows her whole for 8s and her greatsword grows into a monstrous living blade. Swings lash out with tendrils of crimson, the heavy leaps farther and lands harder, Tendril recharges twice as fast, and she takes 25% less damage and feeds on what she cuts.',
        lifesteal: 0.08,
        attacks: {
          light: { wave: { speed: 28, size: 1.2, color: 0xff2a44, homing: 0.4, count: 2, spread: 0.14, look: 'rift', dmg: 12, poise: 4 } },
          heavy: { dmg: 110, poise: 60, leap: { height: 5.2, dist: 10, maxDist: 17, time: 0.9, recover: 0.26, radius: 5, crouch: 0.2, apex: 0.4, strikeFrac: 0.71 } },
        } },
      bars: { vigor: 3, might: 5, agility: 4 },
    },
    shinobi: {
      name: 'Shinobi',
      desc: 'A fox-masked spirit ninja. Shuriken at range, a dash that cuts straight through the foe, and a ward that sends his spells back.',
      trait: 'Ninja: double jump, an air dash, and Deflect (E) to return projectiles to their sender.',
      story: 'The fox spirit wore him first; now he wears it. He moves between the moon-shadows and never stays where the blow lands.',
      model: 'assets/models/ps2_shinobi_rigged.glb',
      animSource: 'assets/models/samurai-rig2.glb',
      extraClips: ['Sword_Dash', 'Sword_Block'],
      clipSwap: { Idle: 'Sword_Idle', Run: 'Sprint_Loop' },
      // The katana on his back is part of the model; the drawn blade only appears for the ultimate
      weapon: 'assets/models/ps2_ronin_katana_game.glb', weaponH: 1.05, grip: 0.18, weaponTint: 0x9affd0, weaponInUlt: true,
      doubleJump: true,
      height: 1.78, hp: 92, stamina: 120, speed: 8.6, armor: 0, atkSpeed: 1.4, // EHP 92: lives by mobility
      // Swift Strike: the dodge is a dash that cuts through him (and works in the air); free during Spirit Blade
      dodge: { speed: 17, time: 0.34, iframes: 0.16, cost: 24, recover: 0.14, air: true, airCharges: 1, clip: 'Sword_Dash', strike: { dmg: 10, poise: 3, every: 2.5 }, freeInForm: true },
      deflect: { time: 1.1, cooldown: 7 },
      light: { cost: 10, dmg: 7, poise: 3, range: 0, clips: ['Spell_Simple_Shoot'], // 3 x 7: ranged pays for its safety
        projectile: { speed: 40, size: 0.32, color: 0x5affb0, homing: 0.6, count: 3, spread: 0, look: 'shuriken' } },
      heavy: { cost: 20, dmg: 11, poise: 5, range: 0, clips: ['OverhandThrow'],
        projectile: { speed: 36, size: 0.36, color: 0x5affb0, homing: 0.3, count: 3, spread: 0.2, look: 'shuriken' } },
      // Ultimate (F): Jade Dragon. A spirit dragon dives through the foe; 7 s with the katana drawn (ranged jade slashes)
      ult: { type: 'spiritblade', name: 'Jade Dragon', active: 7, glow: 0x3affa0, clip: 'Sword_Regular_C',
        desc: 'Unleash the fox spirit as a jade dragon that coils around you and dives through the foe again and again. For 7s the katana is drawn: swings throw jade crescents, the heavy hurls a cross of great slashes, and Swift Strike is free and chains dash after dash.',
        dragon: { dmg: 30, poise: 14, size: 1 },
        attacks: {
          light: { projectile: null, range: 3.8, dmg: 40, poise: 15, clips: ['Sword_Regular_A', 'Sword_Regular_B'], lunge: 6, lungeTime: 0.15,
            wave: { speed: 30, size: 0.9, color: 0x3affa0, homing: 0.3, count: 1, look: 'rift', dmg: 14, poise: 4 } },
          heavy: { range: 4.2, dmg: 44, poise: 26, clips: ['Sword_Regular_C'], lunge: 10, lungeTime: 0.22,
            projectile: { speed: 34, size: 1.5, color: 0x3affa0, homing: 0.4, count: 2, spread: 0.18, look: 'rift' } },
        } },
      bars: { vigor: 1, might: 3, agility: 5 },
    },
    werewolf: {
      name: 'Werewolf',
      desc: 'A cursed beast of tooth and claw. Relentless clawing combos and savage pouncing lunges.',
      trait: 'Blood Moon: only the beast feeds. In his frenzy and with Throat Tear, the blood he draws heals him.',
      story: 'A huntsman bitten on the night the Warden\'s fires swallowed the moon. The curse took his name and his family, but not his memory of who lit the flames. Now the beast hunts the hunter.',
      // Ash-grey form in the Blood Moon beast's art style (Meshy, from a render of the beast), so the
      // transformation reads as the same creature powering up. Retargeted like the beast: no reference pose.
      model: 'assets/models/ps2_werewolf_v2_rigged.glb',
      animSource: 'assets/models/werewolf-rig.glb', // borrow the original werewolf's animations
      // Beast stances from the borrowed set: the hunched sword-ready idle and the forward-leaning sprint read as
      // a predator; the upright idle leaned back and the plain run flung his long arms out like a T
      clipSwap: { Idle: 'Sword_Idle', Run: 'Sprint_Loop' },
      weapon: null, doubleJump: true, hitStyle: 'claw',
      height: 2.2, hp: 105, stamina: 120, speed: 8.2, armor: 0.1, atkSpeed: 1.45, // EHP 117, fast claws (no lifesteal in his base form: it was far too strong)
      dodge: { speed: 11.5, time: 0.43, iframes: 0.24, cost: 17 },
      // Light: quick flowing claw swipes that glide forward a little
      // (unarmed one-handed slashes read as low claw rakes; boxing jabs looked goofy on a beast). minDuration keeps
      // the old jab/cross timing, since these clips are much shorter
      light: { cost: 12, dmg: 28, poise: 10, range: 2.8, clips: ['Sword_Regular_A', 'Sword_Regular_B'], minDuration: 0.54, lunge: 5, lungeTime: 0.2 },
      // Heavy: a savage leaping pounce that homes in on the boss when launched at him
      heavy: { minDuration: 0.95, cost: 29, dmg: 76, poise: 40, range: 3.2, clips: ['Sword_Dash', 'Melee_Hook'], lunge: 17, lungeTime: 0.42, hop: 4.5, homing: true },
      // Ultimate (F): howls at a blood moon and enters a frenzy - harder hits, improved lifesteal, cheaper actions
      // form: during the frenzy he becomes the Blood Moon beast (Meshy model, 9.5k tris, 1024px texture, 0.9 MB),
      // it plays the werewolf's clips on the same playheads, plus its own transformation roar (main.js)
      ult: { type: 'frenzy', name: 'Blood Moon Frenzy', active: 6, desc: 'A howl summons the blood moon and he becomes the beast: 6s of +30% damage, 10% lifesteal and half stamina costs.', clip: 'Idle_Rail_Call',
        form: { model: 'assets/models/ps2_blood_moon_werewolf_rigged.glb', height: 2.9 } },
      ability: { type: 'howl', name: 'Savage Howl', cooldown: 9, radius: 6, dmg: 20, poise: 55 }, // E: a staggering roar
      bars: { vigor: 3, might: 3, agility: 4 },
    },
    plague: {
      name: 'Plague Doctor',
      desc: 'A beaked physician of the pits who treats the living like a disease. He hurls vials of contagion, breathes plague through his mask, and with one word makes it all burst at once.',
      trait: 'Blight: every vial that shatters on the foe adds Blight, and his plague breath adds it fast (up to eight). It fades if you stop. Purge (E) spends it all.',
      story: 'He walked into the quarantine wards with a mask and a cane and never came out the same. The sickness did not kill him; it taught him. Now he carries the cure and the cause in the same glass vials.',
      model: 'assets/models/ps2_plague_doctor_rigged.glb',
      animSource: 'assets/models/blue-knight.glb', // jumps, rolls, hits, drinking and death from the shared set
      previewIdle: { src: 'assets/models/blue-knight.glb', clip: 'Idle_FoldArms_Loop' }, // upright, arms folded, on the select screen
      extraAnims: { src: 'assets/models/ps2_plague_moves.glb', native: true, pinHips: true, capHips: ['Plague_Smash'], // the smash leaps in its clip: he stays on the ground but still drops into the crouch
        clipRate: { Run: 2.1 }, // the stalk is a slow walk: quickened to his running pace
        map: { Plague_Stance: 'Idle', Plague_Stalk: 'Run', Plague_Death: 'Death01', Plague_Smash: ['Plague_Smash', 0, 1.6],
          Plague_Combo: [['Plague_A', 0, 1.2], ['Plague_B', 1.15, 2.1], ['Plague_C', 2.0, 3.0]] } }, // one cane combo, cut where each blow begins
      // His stance hangs the head almost straight down: stand him up straight while he idles (main.js postureFix)
      posture: { states: ['idle'], turn: { Spine02: 0.3, neck: 0.45, Head: 0 } },
      weapon: 'assets/models/ps2_plague_cane.glb', weaponH: 1.25, grip: 0.2, weaponTint: 0x8a9a84,
      fxColors: [0x7aff5a, 0xd8ffc8, 0x2a8a3a, 0x0a1408], hitColor: 0x7aff5a,
      height: 1.9, hp: 100, stamina: 120, speed: 7.7, armor: 0.06, atkSpeed: 1.05,
      blight: { max: 8, hold: 7 },
      dodge: { speed: 11.5, time: 0.44, iframes: 0.23, cost: 18 },
      // Light: a flicked vial of contagion; every third throw is a fan of three
      light: { cost: 12, dmg: 16, poise: 6, range: 0, clips: ['Plague_A', 'Plague_B', 'Plague_C'],
        hitFracs: { Plague_A: 0.58, Plague_B: 0.72, Plague_C: 0.35 },
        projectile: { speed: 27, size: 0.42, color: 0x7aff5a, homing: 0.8, count: 1, look: 'vial', blight: 1 } },
      // Heavy: he bows and exhales the plague through his beak, a rolling cone of gas
      heavy: { cost: 30, dmg: 0, poise: 0, range: 0, clips: ['Plague_Smash'], hitFracs: { Plague_Smash: 0.5 },
        breath: { range: 8, arc: 0.62, ticks: 7, every: 0.11, dmg: 9, poise: 5 } },
      echoEvery: 3,
      ability: { type: 'purge', name: 'Purge', cooldown: 8, radius: 5, reach: 22, perStack: 12, poisePerStack: 6, heal: 0.012, color: 0x7aff5a },
      ult: { type: 'pestilence', name: 'Black Death', active: 7, clip: 'Plague_Smash',
        desc: 'For 7s a choking plague cloud follows you, gnawing at everything near and filling the foe with Blight. When it ends, all of it bursts half again as hard.' },
      bars: { vigor: 3, might: 3, agility: 3 },
    },
  };
  

// ---------- Kits: each fighter's skill tree ----------
// Two slots: E (the first option is the fighter's own ability above; the Shinobi's is Deflect) and C (new).
// The second option of each slot unlocks with mastery rank (progression.js KIT_UNLOCK). Generic ability types,
// handled in main.js tryAbility: nova (a burst around her), volley (projectiles), dash (a damaging dash),
// surge (a timed self-buff), ward (a shield that soaks damage), hex (the boss takes more damage), zone (a patch of
// ground that hurts what stands in it), mend (heal), summon (thralls); plus the fighters' own special types.
// Each fighter's two abilities: E is her own (`ability`, or the Shinobi's `deflect`), C the second one below.
// (A version where each slot offered a choice of two, unlocked by mastery, is kept on the git branch
// `draft/kit-choices`, with its ten other abilities: Oathsworn Charge, Consecrate, Wind Step, Petal Storm, Frost Ring,
// Arcane Barrage, Grave Spikes, Grave Call, Stone Guard, Fault Line, Pixie Dash, Starshower, Crimson Riposte, Hemorrhage,
// Severance, Parasite Snare, Smoke Bomb, Kunai Fan, Pounce, Rend.)
const ABILITY_C = {
  plague: { type: 'zone', aim: true, range: 16, name: 'Miasma Flask', desc: 'Lob a flask where you aim: it bursts into a green cloud for 6s that hurts what stands in it and feeds it Blight.', cooldown: 13, radius: 4, time: 6, dps: 14, blightEvery: 1, color: 0x7aff5a },
  knight: { type: 'volley', name: 'Shield Throw', desc: 'Hurl your shield spinning at the foe with your whole body: it hits hard, rocks him off balance and bursts in holy light.', cooldown: 8, dmg: 58, poise: 62, clip: 'OverhandThrow', projectile: { speed: 30, size: 1.15, color: 0xffe0a0, homing: 0.9, count: 1, spread: 0, look: 'shuriken', flare: [0xffe0a0, 0xffffff, 0xffc060] } },
  samurai: { type: 'volley', name: 'Crescent Moon', desc: 'A flying cut: a crescent of steel races out along the ground, slicing whatever it passes.', cooldown: 9, dmg: 40, poise: 22, projectile: { speed: 34, size: 1.4, color: 0xff8aa8, homing: 0.3, count: 1, spread: 0, look: 'rift' } },
  mage: { type: 'rune', name: 'Gravity Rune', desc: 'Mark a spot (your target, or where you aim): a beat later it collapses in a violet implosion. Lead him onto it.', cooldown: 12, range: 16, delay: 0.9, radius: 3.6, dmg: 60, poise: 42, color: 0xa070ff },
  necromancer: { type: 'swap', name: 'Soul Swap', desc: 'Trade places with the thrall nearest the foe, bursting in grave-fire where you arrive.', cooldown: 5, radius: 3.2, dmg: 30, poise: 18, color: 0x5fffd0 },
  golem: { type: 'volley', name: 'Boulder Toss', desc: 'Heave a boulder that crushes what it hits.', cooldown: 8, dmg: 62, poise: 40, projectile: { speed: 24, size: 1.3, color: 0xb0a080, homing: 0.4, count: 1, spread: 0, look: 'star' } },
  fairy: { type: 'trap', name: 'Fae Ring', desc: 'Grow a ring of toadstools at your feet: when he steps into it he falls asleep for 2s (sleepers take more damage).', cooldown: 16, radius: 2.6, sleep: 2, dmg: 10, poise: 0, arm: 0.6, life: 15, color: 0xffa8f0 },
  shade: { type: 'zone', name: 'Blood Pool', desc: 'Spill a pool of blood that eats at foes for 5s, and drink from it.', cooldown: 15, radius: 3.8, time: 5, dps: 22, drain: 0.4, color: 0xa0081c },
  riftblade: { type: 'nova', name: 'Spike Burst', desc: 'Black spikes burst from your body, impaling everything within 4.5 m.', cooldown: 11, radius: 4.5, dmg: 42, poise: 26, color: 0xa8a8bc },
  shinobi: { type: 'parry', name: 'Substitution', desc: 'For a moment, a blow that would land hits a log instead: you vanish in smoke and reappear behind him with a cut.', cooldown: 9, time: 0.8, riposte: 'behind', log: true, reach: 14, dmg: 42, poise: 18, color: 0x9affd0 },
  werewolf: { type: 'dash', name: 'Throat Tear', desc: 'Lunge 7 m onto the foe and bite: you drink a quarter of the damage it deals.', cooldown: 10, dist: 7, dmg: 48, poise: 20, drain: 0.25, color: 0xff3030 },
};
const ABILITY_E_DESC = {
  plague: 'Speak the word: all the Blight on the foe bursts, wherever he stands. More Blight, a bigger blast, a longer stagger, and it mends you a little.',
  knight: 'Raise your shield for a moment: a blow it blocks readies an Oathbound Riposte.',
  samurai: 'Take the Iai stance: struck in it, you dash in and cut him down.',
  mage: 'Blink 7 m the way you move, out of harm’s reach.',
  necromancer: 'Detonate every thrall you have raised in a burst of grave-fire.',
  golem: 'Stomp: the ground shakes around you, knocking the poise out of him.',
  fairy: 'A moonwell blooms at your feet: stand in it to heal.',
  shade: 'Burst into blood and drop on him from behind; he is marked.',
  riftblade: 'A living lash reels you onto the boss (or drags a small foe to you); your next swing lands harder.',
  shinobi: 'Deflect: projectiles fly back at their sender and melee is turned aside.',
  werewolf: 'A savage howl: a shockwave that staggers everything within 6 m and throws small foes back.',
};
for (const k in ABILITY_C) if (CLASSES[k]) {
  CLASSES[k].abilityC = ABILITY_C[k];
  if (CLASSES[k].ability) CLASSES[k].ability.desc = ABILITY_E_DESC[k];
  if (CLASSES[k].deflect) CLASSES[k].deflect.desc = ABILITY_E_DESC[k];
}

// Fighter guide (the Abilities overlay, `renderInsight` in main.js): what each basic move does and how to play
// the fighter. Abilities, the ultimate and the trait are read from the class itself, so they never drift.
const INSIGHT = {
  plague: { role: 'Ranged · build and burst',
    light: 'Flick a vial of contagion that shatters on the foe and adds Blight. Every third throw is a fan of three.',
    heavy: 'Plague Breath: he bows and exhales a rolling cone of gas that hits everything in front of him and piles on Blight.',
    dodge: 'A steady roll.',
    tips: ['Build to eight Blight from range, then Purge (E) during his recovery for a huge burst and stagger.', 'Blight fades after 7 s without a hit, so do not sit on it. Lob a Miasma Flask (C) where he is heading to keep it going.'] },
  knight: { role: 'Melee · balanced',
    light: 'Steady sword cuts; every third swing of a chain is a heavier finisher.',
    heavy: 'A two-handed overhead blow that breaks posture.',
    dodge: 'A reliable roll. Rolling through a blow readies the Oathbound Riposte: your next hit deals 60% more.',
    tips: ['Roll into his swings, not away: the riposte is your best damage.', 'Bulwark (E) blocks one blow and readies the riposte too.'] },
  samurai: { role: 'Melee · fast combos',
    light: 'Quick katana cuts, cheap on stamina, that chain into long strings.',
    heavy: 'Iai Dash: a lunging draw-cut over several metres, briefly invincible.',
    dodge: 'A quick roll. He can double-jump.',
    tips: ['Flow: each clean hit speeds his blade up (up to 30%); taking a hit breaks it.', 'Use the heavy to close distance or slip through a blow.'] },
  mage: { role: 'Ranged · caster',
    light: 'Arcane bolts that home in a little when you are locked on. Every third one splits into three.',
    heavy: 'A slow void orb that hits hard and staggers.',
    dodge: 'A roll, costlier than most.',
    tips: ['Keep your distance and use Blink (E) to escape when he closes in.', 'Lock on (Q) for homing; free-aimed spells fly where the camera looks.'] },
  necromancer: { role: 'Ranged · summoner',
    light: 'Bone shards thrown from range.',
    heavy: 'Raise two skeleton thralls (up to five at once) that fight for 15 s; their hits heal you.',
    dodge: 'A roll.',
    tips: ['Keep thralls up so he splits his attention.', 'Corpse Burst (E) detonates your thralls for big damage.'] },
  golem: { role: 'Melee · tank',
    light: 'Slow, crushing fist blows with a lot of damage each.',
    heavy: 'Curl into a boulder and roll through the foe (steer while rolling, 4 s cooldown).',
    dodge: 'A slow, heavy roll with a short invincible window.',
    tips: ['Stoneskin: you take 25% less damage, so you can trade blows.', 'Hold Space to roll as a boulder to get around the arena.'] },
  shade: { role: 'Melee · assassin',
    light: 'Fast raking claw strikes, very cheap on stamina.',
    heavy: 'Hurl three blood bolts; the ones that land put a Blood Mark on the foe.',
    dodge: 'She bursts into red mist for a brief instant. Time it: there is a beat of recovery after, and dodging again at once protects less.',
    tips: ['A blow on a marked foe, or from behind, is a backstab: +80% damage.', 'Her ultimate is a beam aimed with the camera: you are rooted while it pours, and it heals you.'] },
  riftblade: { role: 'Melee · heavy hitter',
    light: 'A four-cut chain thrown with her whole body: down across from the right, stepping through, down across from the left, a wide low reap, then she springs and slams the blade into the floor (the finisher: 30% more damage).',
    heavy: 'A soaring leap (up to 15 m) that cuts down from the air and hits everything near the landing. Blows pass under her mid-flight.',
    dodge: 'A roll. While Unbound she dissolves into ooze instead.',
    tips: ['Tendril (E) reels her onto the boss with invincibility, and her next swing hits 50% harder.', 'Use the leap to cross the arena or jump over ground attacks.'] },
  shinobi: { role: 'Ranged · mobile',
    light: 'Three shuriken thrown in a line.',
    heavy: 'Three shuriken fanned wide.',
    dodge: 'Swift Strike: a fast dash that nicks what it passes (at most every 2.5 s). One per jump in the air, a beat of recovery after, and dashing again at once protects less.',
    tips: ['Double-jump and air-dash to stay out of reach.', 'Deflect (E) sends projectiles back and negates a melee blow.'] },
  werewolf: { role: 'Melee · aggressive',
    light: 'Clawing swipes that lunge forward a little.',
    heavy: 'A savage pounce that leaps onto the foe.',
    dodge: 'A roll. He can double-jump.',
    tips: ['He only heals as the beast and with Throat Tear (C): save the frenzy for when you are hurt.', 'Savage Howl (E) staggers him: howl when he is about to swing, then punish.'] },
  fairy: { role: 'Ranged · support',
    light: 'Three sparks of pixie dust that strongly home in.',
    heavy: 'A fae-seed that bursts into a bloom, damaging the foe and healing you.',
    dodge: 'A nimble roll with a long invincible window.',
    tips: ['Hold Space to float; casting in the air keeps most of her drift.', 'Moonwell (E) lays a healing circle: fight from inside it.'] },
};
// ownAbility: her own E, for the guide
for (const k in INSIGHT) if (CLASSES[k]) Object.assign(CLASSES[k], { insight: INSIGHT[k], ownAbility: CLASSES[k].deflect ? { name: 'Deflect', cooldown: CLASSES[k].deflect.cooldown, desc: CLASSES[k].deflect.desc } : CLASSES[k].ability });
