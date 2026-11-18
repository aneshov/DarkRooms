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
      weapon: 'assets/models/ps2_dark_sword_low_mb.glb', weaponH: 1.2, grip: 0.2,
      height: 1.8, hp: 110, stamina: 110, speed: 7.5, armor: 0.15, atkSpeed: 0.95, // EHP 129, steady swings
      // Oathbound: a roll that a blow passes through readies a counter (the next melee hit within the window)
      counter: { mul: 1.6, window: 1.6 },
      dodge: { speed: 11, time: 0.45, iframes: 0.23, cost: 18 },
      light: { cost: 14, dmg: 35, poise: 14, range: 2.9, clips: ['Sword_Regular_A', 'Sword_Regular_B'] },
      heavy: { cost: 28, dmg: 82, poise: 42, range: 3.3, clips: ['Sword_Attack'] },
      // Ultimate (F): three pillars of holy moonfire crash down on the boss while a sacred aegis shields him
      ult: { type: 'judgment', name: 'Oath of Judgment', active: 6, desc: 'Three pillars of moonfire smite the foe; a holy aegis halves damage taken.', clip: 'Sword_Attack' },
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
      light: { cost: 15, dmg: 24, poise: 7, range: 0, clips: ['Spell_Simple_Shoot'], projectile: { speed: 32, size: 0.22, color: 0x7fb8ff, homing: 0.9, count: 1 } },
      heavy: { cost: 36, dmg: 70, poise: 30, range: 0, clips: ['OverhandThrow'], projectile: { speed: 17, size: 0.55, color: 0xa070ff, homing: 2.0, count: 1, look: 'void' } },
      // Ultimate (F): pulls dying stars from the sky in a meteor storm around the boss
      ult: { type: 'starfall', name: 'Starfall', active: 3.5, desc: 'Calls a storm of dying stars down upon the foe.', clip: 'Spell_Simple_Enter' },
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
      height: 1.8, hp: 100, stamina: 110, speed: 7.3, armor: 0, // EHP 100 + thrall healing
      dodge: { speed: 11, time: 0.45, iframes: 0.23, cost: 20 },
      // Light: a straight, fast bone shard (barely homes, so you have to aim)
      light: { cost: 14, dmg: 20, poise: 6, range: 0, clips: ['Spell_Simple_Shoot'], projectile: { speed: 30, size: 0.18, color: 0x5fffd0, homing: 0.5, count: 1, look: 'soul' } },
      // Heavy: raise 2 skeleton thralls (max 3 alive, they crumble after a while or when caught in the boss's attacks)
      heavy: { cost: 42, dmg: 0, poise: 0, range: 0, clips: ['Spell_Simple_Enter'], minDuration: 0.85,
        summon: { model: 'assets/models/class-skeleton.glb', count: 2, max: 3, life: 12, dmg: 8, poise: 4, toughness: 3, rate: 1.3, speed: 6.5, height: 1.25, heal: 0.6 } },
      // Ultimate (F): the grave opens - a full legion of thralls rises and a soul-drain tears life from the boss
      ult: { type: 'legion', name: 'Legion of the Grave', active: 8, desc: 'Raises five spectral thralls for 8s and siphons the foe\'s soul to heal you.', clip: 'Spell_Simple_Enter' },
      bars: { vigor: 2, might: 3, agility: 3 },
    },
    golem: {
      name: 'Golem',
      desc: 'Living rune-stone. Crushing fists and immense toughness, but a slow, heavy roll.',
      trait: 'Stoneskin: takes 25% less damage.',
      story: 'Carved a thousand years ago to guard a temple long since fallen, it woke to silence and rubble. The runes on its chest still burn with a single command: destroy the one who broke the seal.',
      model: 'assets/models/Meshy_AI_ps2_dark_golem_rigged_20261114_animated_mixamo_All_animation.glb',
      animSource: 'assets/models/golem-rig2.glb', refPose: ['Walk', 'Walking'], // borrow the original golem's animations (T-pose skin)
      ball: 'assets/models/ps2_dark_boulder_ball.glb', // what he turns into for the rolling heavy
      // Hold Space: roll around as a boulder, faster, with light contact damage
      ballForm: { holdTime: 0.2, speedMul: 1.35, dmg: 8, poise: 3, cooldown: 0.9 },
      weapon: null,
      height: 2.6, hp: 110, stamina: 105, speed: 6.6, armor: 0.25, atkSpeed: 0.85, // EHP 147, slowest but hardest hits
      dodge: { speed: 9.5, time: 0.48, iframes: 0.20, cost: 24 },
      light: { cost: 18, dmg: 48, poise: 18, range: 3.0, clips: ['Punch_Jab', 'Punch_Cross'] },
      // Heavy: curls into a boulder and rolls where he is aimed. A big committed move: 4 s cooldown, a slow
      // unroll to punish, and it only steers toward the boss when launched at him. (Was 95 dmg / 55 poise /
      // 32 stamina, always homing and spammable: two charges staggered a boss for a free critical.)
      heavy: { cost: 42, dmg: 62, poise: 30, range: 0, clips: [], roll: { speed: 16, time: 0.8, tuck: 0.25, unroll: 0.55, cooldown: 4, steer: 1.5 } },
      // Ultimate (F): slams the earth three times sending out quakes; runes harden his stone skin
      ult: { type: 'quake', name: 'Earthshatter', active: 6, desc: 'Three seismic slams crack the arena; runes harden his skin for 6s.', clip: 'Punch_Cross' },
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
      bars: { vigor: 1, might: 3, agility: 5 },
    },
    shade: {
      name: 'Shade',
      desc: 'A hooded knife from the undercroft. Quick reverse-grip stabs up close, a fan of thrown knives at range, and a dodge that steps through the dark.',
      trait: 'Marked for Death: a knife that lands marks the foe; your next blow on a marked foe is a backstab. Backstabs deal 80% more.',
      story: 'Raised in the drowned undercroft beneath the Cloister, the Shade was taught that a name is the only thing worth stealing. Four names hang over the Dark Rooms. The Shade has come for all of them.',
      model: 'assets/models/ps2_shade_rigged.glb',
      animSource: 'assets/models/samurai-rig2.glb', // jumps, hit reactions, drinking and death from the shared set
      // Her own fighting clips, made on her own rig: a crouched knife stance, a lunging stab, a close reverse cut,
      // an overhand throw and a forward-leaning sprint (trimmed so the contact falls where the game deals damage)
      extraAnims: {
        src: 'assets/models/ps2_shade_moves.glb',
        map: {
          Combat_Stance: 'Idle', Lean_Forward_Sprint_inplace: 'Run',
          Thrust_Slash: ['Shade_Stab', 0.35, 1.25], Elbow_Strike: ['Shade_Cut', 0.8, 1.75], Over_Shoulder_Throw: ['Shade_Throw', 2.85, 4.1],
        },
      },
      // A short dark blade: the knight's sword prop, cut down to dagger length and tinted
      weapon: 'assets/models/ps2_dark_sword_low_mb.glb', weaponH: 0.62, grip: 0.1, weaponTint: 0x9ad8cc,
      height: 1.75, hp: 88, stamina: 125, speed: 8.6, armor: 0, atkSpeed: 1.5, backstab: 1.8, // EHP 88: lives by the dodge
      // Shadowstep: the body vanishes for the dodge and reappears in a puff of dark
      dodge: { speed: 12.5, time: 0.42, iframes: 0.27, cost: 14, shadow: true },
      light: { cost: 8, dmg: 15, poise: 5, range: 2.5, clips: ['Shade_Stab', 'Shade_Cut'] },
      // Heavy: three knives in a tight fan; each that lands renews the mark
      heavy: { cost: 24, dmg: 16, poise: 7, range: 0, clips: ['Shade_Throw'],
        projectile: { speed: 36, size: 0.5, color: 0x9affe8, homing: 0.5, count: 3, spread: 0.11, knife: true, mark: 5 } },
      // Ultimate (F): vanish. The foe keeps fighting the place you disappeared from
      ult: { type: 'veil', name: 'Veil of Night', active: 5, desc: 'Vanish for 5s: the foe loses you and strikes where you stood. Every blow from the veil is a backstab.', clip: 'Shade_Throw' },
      bars: { vigor: 1, might: 2, agility: 5 },
    },
    riftblade: {
      name: 'Riftblade',
      desc: 'She fell through a crack in the world and came back half crystal. A greatsword swung fast and wide, and a leap that brings it down like a meteor.',
      trait: 'Rift Leap: the heavy is a high leap that crashes down in an overhead slam, hitting all around where she lands. Airborne, blows pass under her.',
      story: 'She fell through a crack in the world as a child and spent seven years in the place between. She came back with the blade, and the rift came back in her: her left arm is crystal now, and the dark between the stars shows through.',
      model: 'assets/models/ps2_riftblade_v2_rigged.glb',
      animSource: 'assets/models/blue-knight.glb', // jumps, rolls, hits, drinking and death from the shared set
      // Her own clips, made on her own rig (trimmed so each strike falls where the game deals damage)
      extraAnims: {
        src: 'assets/models/ps2_riftblade_v2_moves.glb',
        map: {
          Combat_Stance: 'Idle', Lean_Forward_Sprint_inplace: 'Run',
          Left_Slash: ['Rift_SwingA', 0.3, 1.3], Right_Hand_Sword_Slash: ['Rift_SwingB', 0.12, 1.1],
          Heavy_Hammer_Swing: ['Rift_Smash', 0.55, 1.83], Basic_Jump: ['Rift_Leap', 1.35, 3.35],
        },
        flatHips: ['Rift_Leap'], // the leap's height comes from the game's arc, not the clip
      },
      // Her own greatsword: dark steel split by a glowing rift crack, crystal guard (Meshy)
      weapon: 'assets/models/ps2_rift_greatsword.glb', weaponH: 1.7, grip: 0.3,
      height: 1.75, hp: 112, stamina: 115, speed: 7.6, armor: 0.1, atkSpeed: 1.15, // EHP 124
      dodge: { speed: 11.5, time: 0.44, iframes: 0.24, cost: 17 },
      // A fast two-swing chain into a two-handed smash finisher whose blade lands late
      light: { cost: 14, dmg: 30, poise: 12, range: 3.6, clips: ['Rift_SwingA', 'Rift_SwingB', 'Rift_Smash'], hitFracs: { Rift_SwingA: 0.42, Rift_SwingB: 0.42, Rift_Smash: 0.76 } },
      // Heavy: the Rift Leap. Up and over, then down in an overhead slam that hits all around the landing
      heavy: { cost: 30, dmg: 84, poise: 48, range: 0, clips: ['Rift_Leap'],
        leap: { height: 3.4, dist: 7, maxDist: 11, time: 0.62, recover: 0.5, radius: 3.4 } },
      // Ultimate (F): Riftborn. 7 s: the greatsword grows and burns, swings throw rift waves, the heavy steps
      // through the rift to cleave him from behind, and she takes a quarter less damage
      ult: { type: 'riftborn', name: 'Riftborn', active: 7, dr: 0.25, glow: 0xa040ff, clip: 'Rift_Smash',
        desc: 'Tear open the rift: a burst around you, then 7s with a burning greatsword. Swings hurl rift waves; the heavy steps through the rift behind the foe; you take 25% less damage.',
        attacks: {
          light: { wave: { speed: 26, size: 1.1, color: 0xb050ff, homing: 0.4, count: 1, look: 'rift', dmg: 16, poise: 5 } },
          heavy: { leap: null, blinkBehind: true, lunge: 0, dmg: 95, poise: 55, range: 4.2, minDuration: 1.0, clips: ['Rift_Smash'] },
        } },
      bars: { vigor: 4, might: 5, agility: 3 },
    },
    shinobi: {
      name: 'Shinobi',
      desc: 'A fox-masked spirit ninja who fights in the air: shuriken at range, an uppercut that launches him, a dash that cuts straight through the foe, and a ward that sends spells back.',
      trait: 'Ninja: double jump, an air dash, a launching Rising Fang, and Deflect (E) to return projectiles to their sender.',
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
      dodge: { speed: 17, time: 0.34, iframes: 0.22, cost: 16, air: true, clip: 'Sword_Dash', strike: { dmg: 28, poise: 14 }, freeInForm: true },
      deflect: { time: 1.1, cooldown: 7 },
      light: { cost: 10, dmg: 9, poise: 3, range: 0, clips: ['Spell_Simple_Shoot'],
        projectile: { speed: 40, size: 0.32, color: 0x5affb0, homing: 0.6, count: 3, spread: 0, look: 'shuriken' } },
      // Rising Fang: a spirit-blade uppercut that launches him into the air, ready for an air dash
      heavy: { cost: 22, dmg: 34, poise: 16, range: 3.3, clips: ['Sword_Regular_C'], lunge: 5, lungeTime: 0.18, hop: 9.5, fx: 'jade', minDuration: 0.6 },
      // Ultimate (F): Spirit Blade. 6 s with the katana drawn: wide heavy slashes, and Swift Strike costs nothing
      ult: { type: 'spiritblade', name: 'Spirit Blade', active: 6, glow: 0x3affa0, clip: 'Sword_Regular_C',
        desc: 'Draw the spirit katana for 6s: your attacks become wide jade slashes and Swift Strike is free and hits harder.',
        attacks: {
          light: { projectile: null, range: 3.8, dmg: 42, poise: 16, clips: ['Sword_Regular_A', 'Sword_Regular_B'], lunge: 6, lungeTime: 0.15 },
          heavy: { projectile: null, range: 4.2, dmg: 70, poise: 30, clips: ['Sword_Regular_C'], lunge: 12, lungeTime: 0.25 },
        } },
      bars: { vigor: 1, might: 3, agility: 5 },
    },
    werewolf: {
      name: 'Werewolf',
      desc: 'A cursed beast of tooth and claw. Relentless clawing combos and savage pouncing lunges.',
      trait: 'Bloodlust: claw hits heal you for 10% of the damage dealt.',
      story: 'A huntsman bitten on the night the Warden\'s fires swallowed the moon. The curse took his name and his family, but not his memory of who lit the flames. Now the beast hunts the hunter.',
      // Ash-grey form in the Blood Moon beast's art style (Meshy, from a render of the beast), so the
      // transformation reads as the same creature powering up. Retargeted like the beast: no reference pose.
      model: 'assets/models/ps2_werewolf_v2_rigged.glb',
      animSource: 'assets/models/werewolf-rig.glb', // borrow the original werewolf's animations
      // Beast stances from the borrowed set: the hunched sword-ready idle and the forward-leaning sprint read as
      // a predator; the upright idle leaned back and the plain run flung his long arms out like a T
      clipSwap: { Idle: 'Sword_Idle', Run: 'Sprint_Loop' },
      weapon: null, doubleJump: true, hitStyle: 'claw',
      height: 2.2, hp: 105, stamina: 120, speed: 8.2, armor: 0.1, lifesteal: 0.1, atkSpeed: 1.45, // EHP 117 + lifesteal, fast claws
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
      ult: { type: 'frenzy', name: 'Blood Moon Frenzy', active: 6, desc: 'A howl summons the blood moon and he becomes the beast: 6s of +30% damage, 25% total lifesteal and half stamina costs.', clip: 'Idle_Rail_Call',
        form: { model: 'assets/models/ps2_blood_moon_werewolf_rigged.glb', height: 2.9 } },
      bars: { vigor: 3, might: 3, agility: 4 },
    },
  };
  
