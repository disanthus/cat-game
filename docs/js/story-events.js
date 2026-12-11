
/* Story Events */

window.StoryEvents = (() => {
    let game = null;

    function initialize(dependencies) {
        game = dependencies;
    }

    function offerRescuerAdoption(event) {
        const rescue = event.choices.find(choice => choice.id === "bring_kit_home");
        return {
            ...event, choices: [rescue, {
                ...rescue, id: "adopt_rescued_kit", text: "Bring the kit home and offer to adopt",
                outcome: "{patrol} brought the kit to camp and offered to raise the kit."
            }, ...event.choices.filter(choice => choice !== rescue)]
        };
    }

    function buildPatrolConflict(actor, other, enmity, rivalry) {
        const otherPronouns = CatPronouns.get(other);
        if (enmity) {
            return {
                id: "patrol_trust",
                pairCooldown: 5,
                title: "Giving credit",
                description: `Back in camp, ${other.name} tells the patrol leader that ${actor.name} secured a hunting trail that no one else noticed. ${other.name} could easily have claimed the credit.`,
                decisionMaker: "actor",
                choices: [
                    { id: "accept", text: `Give ${otherPronouns.object} a chance`, outcome: `${actor.name} thanked ${other.name} for giving ${CatPronouns.get(actor).object} credit. It was a start.` },
                    { id: "doubt", text: "Keep your distance", outcome: `${actor.name} let ${other.name} finish speaking and kept ${CatPronouns.get(actor).possessive} distance, wary of ${other.name}'s true intentions.` }
                ]
            };
        }
        const friendly = rivalry?.kind !== "shared_crush" && Relationships.rivalryTone(actor, other) === "friendly";
        if (friendly) return {
            id: "patrol_rivalry", pairCooldown: 5, title: "A Friendly Rematch", decisionMaker: "actor",
            description: `Back in camp, ${other.name} gives ${actor.name} an amused nudge. They both pulled their weight on patrol, and neither is quite ready to call it a draw.`,
            choices: [
                { id: "rematch", text: `Challenge ${otherPronouns.object} to a friendly rematch`,
                    outcome: `${actor.name} challenged ${other.name} to see who could catch more prey on their next hunt.` },
                { id: "concede", text: `Give ${otherPronouns.object} credit`,
                    outcome: `${actor.name} gave ${other.name} credit for a good hunt. They settled down together to share the prey.` }
            ]
        };
        return {
            id: "patrol_rivalry",
            pairCooldown: 5,
            title: "Keeping score",
            description: rivalry?.kind === "former_apprentice"
                ? `The patrol returns to camp, and ${actor.name} remembers competing with ${other.name} for praise back when they were apprentices. Now the Clan is waiting to hear how the patrol went.`
                : `Back in camp, the Clan asks how the patrol went. ${actor.name} and ${other.name} both had a paw in getting everyone home, and everyone is listening.`,
            decisionMaker: "actor",
            choices: [
                { id: "rematch", text: `Challenge ${otherPronouns.object} to a rematch`, outcome: `${actor.name} challenged ${other.name} to see who could catch the most prey on their next hunt.` },
                { id: "concede", text: `Give ${otherPronouns.object} credit`, outcome: `${actor.name} told the Clan how much ${other.name} helped and let the contest go for now.` },
                { id: "claim", text: "Take the praise for yourself", outcome: `${actor.name} told the story without mentioning ${other.name}'s help. ${other.name} noticed.` },
                { id: "accuse", text: `Accuse ${otherPronouns.object} of spoiling the hunt`, outcome: `${actor.name} blamed ${other.name} for messing up the hunt. ${other.name} took the accusation personally.` }
            ]
        };
    }

    const FOOTPRINTS_RULES = {
        predatorChance: 0.35,
        warnedPredatorChance: 0.25,
        otherCatChance: 0.35,
        warningBonus: 0.15,
        poorTrackingThreshold: 4,
        predatorRiskBonus: 0.10,
        predatorRiskDays: 5,
        exileReunionChance: 0.40
    };

    function resolveFootprintsEncounter(patrol, warned, predatorRisk = 0, forcedPredator = false) {
        if (!patrol.length) return { outcome: "No cats are available to investigate.", effects: [] };
        const pick = items => items[Math.floor(Math.random() * items.length)];
        const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
        const chance = probability => Math.random() < probability;
        const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
        const effects = [];
        const predatorChance = (warned ? FOOTPRINTS_RULES.warnedPredatorChance : FOOTPRINTS_RULES.predatorChance) + predatorRisk;
        const roll = Math.random();
        const warningBonus = warned ? FOOTPRINTS_RULES.warningBonus : 0;
        const names = patrol.map(cat => cat.name).join(", ");
        const preparation = warned ? "The patrol sends one cat back to warn the Clan, while the rest of the patrol investigates further. " : "Following the tracks, ";
        let outcome;
        let successful = false;

        if (forcedPredator || roll < predatorChance) {
            const predator = pick(["fox", "badger", "dog"]);
            const fighter = ClanPatrols.role(patrol, "fighting");
            const success = chance(clamp(0.35 + fighter.score * 0.05 + warningBonus, 0.05, 0.95));
            if (success) {
                successful = true;
                outcome = `${preparation}${names} encounter a ${predator}. ${fighter.lead.name} leads the patrol in driving it away without injury.`;
            } else {
                const injured = pick(patrol);
                const damage = rand(8, 20);
                effects.push({ type: "health", catId: injured.id, value: -damage });
                effects.push({
                    type: "injury",
                    catId: injured.id,
                    condition: damage >= 17 ? "brokenLeg" : "scrape",
                    chance: damage >= 17 ? .65 : .6
                });
                outcome = `${preparation}${names} encounter a ${predator}. ${injured.name} loses ${damage} health from helping drive it out of the territory. ${injured.health > damage ? "" : ` ${injured.name} dies from ${CatPronouns.get(injured).possessive} injuries.`}`;
            }
        } else if (roll < predatorChance + FOOTPRINTS_RULES.otherCatChance) {
            const stranger = pick(["loner", "kittypet", "rogue"]);
            const intuition = ClanPatrols.role(patrol, "intuition");
            const friendly = chance(clamp(0.40 + intuition.score * 0.04 + warningBonus, 0.05, 0.95));
            successful = friendly;
            if (stranger !== "kittypet") {
                const state = game?.getState();
                const exiles = (state?.exiledCats ?? []).filter(entry =>
                    entry.cat.alive && state.day - (entry.lastEncounterDay ?? -Infinity) >= EVENT_COOLDOWNS.strange_footprints);
                if (exiles.length && chance(FOOTPRINTS_RULES.exileReunionChance)) {
                    const { cat } = pick(exiles);
                    const pronouns = CatPronouns.get(cat);
                    outcome = `${preparation}${names} run into ${cat.name}, now living as a ${stranger} outside the Clan. ` +
                        (friendly ? "A ripple of reluctance moves through the patrol. Eventually, one cat speaks, trading small bits of news with their exiled former clanmate. ${cat.name} leaves on ${pronouns.object} own, disappearing into the brush beyond WinterClan's border." : "The patrol runs ${pronouns.object} off, chasing ${pronouns.object} some distance away from the border before returning to WinterClan territory. Despite their history — or rather, *because* of their history — the exiled cat's presence is not tolerated so near to home.");
                    effects.push({ type: "exile_encounter", catId: cat.id, role: stranger });
                    return { outcome, effects, successful };
                }
            }
            outcome = `${preparation}${names} meet a ${stranger}. ${friendly ? "They have a calm conversation and part on friendly terms." : "They have a tense conversation that nearly ends in a fight."}`;
        } else {
            outcome = `${preparation}${names} find nothing and return to camp.`;
            if (!warned && ClanPatrols.role(patrol, "hunting").score < FOOTPRINTS_RULES.poorTrackingThreshold) {
                effects.push({
                    type: "predator_risk",
                    bonus: FOOTPRINTS_RULES.predatorRiskBonus,
                    days: FOOTPRINTS_RULES.predatorRiskDays
                });
                outcome += ` The patrol lost the trail. Predator encounters are more likely for the next ${FOOTPRINTS_RULES.predatorRiskDays} days.`;
            }
        }
        effects.push({ type: "memory", value: "tracks_encounter", importance: 3, description: outcome });
        return { outcome, effects, successful };
    }

    // How likely a story event is to occur on a
    // day when the game checks for one
    const EVENT_CHANCE = .2;

    // Minimum number of days between story events
    const STORY_EVENT_BUFFER = 2;

    // Minimum number of days before same event can happen again globally
    const EVENT_COOLDOWNS = {
        moonlit_confession: 10,
        unexpected_feelings: 30,
        strange_footprints: 8,
        jealous_words: 5,
        abandoned_kit: 30,
        broken_ground: 10,
        last_goodbye: 30,
        clan_argument: 5,
        friendship_reassessment: 7,
        clan_reconciliation: 3,
        clan_fight: 8,
        discipline_prank: 18,
        discipline_sneaking: 18,
        discipline_roughness: 18,
        discipline_outsider: 18
    }

    const APPRENTICE_PAIR_COOLDOWN = 16;
    const APPRENTICE_EVENTS = [
        {
            id: "apprentice_pawprints",
            title: "Two Sets of Pawprints",
            description: "{apprentice} and {partner} lose a trail in a muddied clearing. After some investigation, they see there are two sets of prints leading in different directions. A fallen log marks the fork between the two sets.",
            choices: [
                ["Compare what you noticed", "{apprentice} spots tamped-down grass and {partner} points out water seeping into an older print. Together they pick up the trail again.", 4],
                ["Search both sides and meet at the fallen log", "{apprentice} and {partner} reunite at the fallen log after spending some more time investigating around the clearing. They discuss observations they made and eventually figure out which way the prey went.", 2]
            ]
        },
        {
            id: "apprentice_moss",
            title: "A Den Full of Moss",
            description: "Rain is coming, and a tear in the apprentices’ den has left {partner}'s nest exposed. {apprentice} finds a dry bundle of moss by the entrance.",
            choices: [
                ["Move the nests and share the dry moss", "The apprentices drag their nests under the thickest patch of brambles and line them with fresh, dry moss. They stay up listening to the first drops hit the roof, exchanging stories about their training today.", 4],
                ["Patch the roof together", "{partner} holds the brambles apart while {apprentice} wedges moss into the exposed spaces. By the time it rains, both nests are dry and the pair are fast asleep to the lull of the drizzle against the rooftop.", 3]
            ]
        },
        {
            id: "apprentice_trade_lessons",
            title: "Trade a Lesson",
            adultRole: "mentor",
            description: "{adult} asks {apprentice} and {partner} to teach each other one trick before the next training session.",
            choices: [
                ["Take turns teaching", "{apprentice} shows {partner:object} how to step through crunchy leaves in the undergrowth without making a sound. {partner} shows {apprentice:object} how to wrestle a cat into a pin.", 4],
                ["Practice the hardest move together", "The apprentices work through the same fighting move with each other until one of them gets it. {adult} gives them time to help each other try again.", 3]
            ]
        },
        {
            id: "apprentice_camp_watch",
            title: "The Dusk Watch",
            adultRole: "officer",
            description: "Before dusk, {adult} asks {apprentice} and {partner} to watch the camp entrance together. A rustle in the bracken is their first chance to decide how to handle a surprise.",
            choices: [
                ["Listen together before reporting", "They decide to wait and listen before calling {adult}. Sitting in determined silence together, they eventually recognize the sound to be the soft footfalls of a returning patrol. {adult} thanks both apprentices for keeping a steady watch.", 4],
                ["Send one apprentice to report while the other watches", "One apprentice diligently keeps watch while the other fetches {adult}. As the other returns with {adult}, a patrol slips through the camp entrance, jaws stuffed with fresh-kill. Everyone is impressed (and a little amused) by {apprentice} and {partner}'s caution while on duty.", 3]
            ]
        }
    ];

    function findApprenticeStory(cats, playerCatId) {
        const history = getStoryHistory();
        if (APPRENTICE_EVENTS.some(event => getCurrentDay() - (history.eventCooldowns[event.id] ?? -Infinity) < 4)) {
            return null;
        }

        const available = cats.filter(cat => cat.alive && !cat.quarantined);
        const apprentices = available.filter(cat => cat.rank === "Apprentice");
        if (apprentices.length < 2) return null;
        const officers = available.filter(cat => cat.rank === "Leader" || cat.rank === "Deputy");
        const candidates = [];
        for (const [index, first] of apprentices.entries()) {
            for (const second of apprentices.slice(index + 1)) {
                if (Relationships.enmityWith(first, second) || Relationships.enmityWith(second, first)) continue;
                const [apprentice, partner] = second.id === playerCatId ? [second, first] : [first, second];
                for (const event of APPRENTICE_EVENTS) {
                    if (!canPairExperienceEvent({ id: event.id, pairCooldown: APPRENTICE_PAIR_COOLDOWN }, apprentice, partner)) {
                        continue;
                    }
                    const adults = event.adultRole === "mentor"
                        ? available.filter(cat => cat !== apprentice && cat !== partner &&
                            (cat.id === apprentice.mentorId || cat.id === partner.mentorId))
                        : officers;
                    const adult = event.adultRole && (adults.find(cat => cat.id === playerCatId) ?? adults[0]);
                    if (event.adultRole && !adult) continue;
                    candidates.push({ event, participants: { apprentice, partner, ...(adult && { adult }) } });
                }
            }
        }
        if (!candidates.length) return null;
        const playerScenes = candidates.filter(entry => involvesPlayer(entry.participants, playerCatId));
        const pool = playerScenes.length && game.chance(.65) ? playerScenes : candidates;
        const { event, participants } = pool[game.rand(0, pool.length - 1)];
        const choices = event.choices.map(([text, outcome, bond], index) => ({
            id: index === 0 ? "together" : "share_duty",
            text,
            outcome,
            effects: [{ type: "apprentice_bond", eventId: event.id, bond, description: outcome }]
        }));
        return {
            participants,
            event: {
                ...event,
                decisionMaker: "apprentice",
                npcChoice: game.chance(.7) ? "together" : "share_duty",
                choices
            }
        };
    }

    function resolveApprenticeBond({ eventId, bond, description }, participants) {
        const { apprentice, partner } = participants;
        const firstBond = game.relationship(apprentice, partner);
        const secondBond = game.relationship(partner, apprentice);
        Relationships.setRelationship(apprentice, partner,
            firstBond + Relationships.routineBondGain(firstBond, bond),
            secondBond + Relationships.routineBondGain(secondBond, bond));
        if (bond >= 4) {
            Relationships.adjustTrust(apprentice, partner, 2);
            Relationships.adjustTrust(partner, apprentice, 2);
        }
        recordPairEvent(eventId, apprentice, partner);
        const outcome = getDialogueText(description, participants);
        game.recordCatEvent(eventId, [apprentice, partner], { description: outcome, importance: 3 });
        return outcome;
    }

    const events = [
        {
            id: "strange_footprints",
            title: "Strange Footprints",
            category: "mystery",
            participantType: "footprints_patrol",
            decisionMaker: "patrol1",
            description:
                "A patrol discovers unfamiliar pawprints pressed into the mud near the territory border.",

            choices: [
                {
                    id: "follow_tracks",
                    text: "Follow the tracks",
                    effects: [
                        { type: "footprints_encounter", warned: false }
                    ]
                },
                {
                    id: "warn_clan",
                    text: "Warn the clan, then investigate prepared",
                    effects: [
                        { type: "footprints_encounter", warned: true }
                    ]
                }
            ]
        },

        {
            id: "moonlit_confession",
            title: "A Moonlit Confession",
            category: "romance",
            description:
                "Under the moonlight, {confessor} finds it hard to ignore {confessor:possessive} feelings for {target}.",

            requiresCats: 2,
            participantType: "confession_pair",
            pairCooldown: 30,
            paragraphsBySpeaker: true,

            dialogue: {
                start: {
                    speaker: "confessor",
                    decisionMaker: "confessor",
                    text: "{confessor} asks {target} to meet {confessor:object} at moonhigh. As they sit together, {target} can tell something is on {confessor}'s mind. After a heartbeat, {confessor} finally makes a decision.",
                    gestureText: "{confessor} motions for {target} to join {confessor:object} at moonhigh. Sitting close, {confessor} hesitates, then shifts {confessor:possessive} paws and makes a decision.",
                    // TODO: add personality text
                    personalityText: {
                        bold:
                            "{confessor} arrives with {confessor:possessive} tail high, buzzing with a nervous excitement that even {target} can feel from a tail-length away. Without any more pretense, {confessor} speaks.",
                        gentle:
                            "",
                        curious:
                            "",
                        patient:
                            "",
                        helpful:
                            "{confessor} arrives with prey, admitting {confessor:subject} thought {target} might be hungry. After sharing a few bites, {confessor} raises {confessor:possessive} head and gazes intently at {target} -- as if something is on {confessor:possessive} mind.",
                        wary:
                            "{target} notices that {confessor} looks especially nervous tonight, shuffling {confessor:possessive} paws and glancing around as if worried about being watched. {confessor} seems like {confessor:subject} might lose {confessor:possessive} nerve at any moment.",
                        playful:
                            "{confessor} bumps {confessor:possessive} shoulder against {target}'s as the two settle in close. {confessor:Possessive} tailtip taps an easygoing rhythm against the ground, but there's a spark of unease in {confessor}'s face.",
                        proud:
                            "{confessor} sits primly before {target}, tail coiled tightly over {confessor:possessive} forepaws.",
                        observant:
                            "",
                        stubborn:
                            "",
                        loyal:
                            "",
                        ambitious:
                            ""
                    },

                    choices: [
                        {
                            text: "Confess.",
                            next: "confession"
                        },
                        {
                            text: "Keep your feelings hidden.",
                            next: "secret"
                        }
                    ]
                },

                confession: {
                    speaker: "confessor",
                    decisionMaker: "target",
                    text: "\"I've wanted to tell you for a long time... I have feelings for you.\"",
                    gestureText: "{confessor} gazes deeply into {target}'s eyes, conveying everything in a look.",
                    // TODO: add personality text
                    personalityText: {
                        bold:
                            "{confessor} purrs. \"{target}, I love you.\"",
                        gentle:
                            "{confessor}'s ears flush, then quietly: \"I really enjoy spending time with you, {target}.\"",
                        curious:
                            "",
                        patient:
                            "",
                        helpful:
                            "",
                        wary:
                            "\"I feel safe with you, {target}, in a way I've never felt with any other cat,\" {confessor} admits, the words rushing from {confessor:possessive} mouth before {confessor:possessive} courage can falter. Ears red, {confessor} looks away. \"And...I like you. I *love* you, i think.\"\n",
                        playful:
                            "",
                        proud:
                            "\"You're alright, {target},\" {confessor} admits with a sniff. It takes {target} a heartbeat to realize that this is a confession. \"And I think we make a good pair. What do you think?\"",
                        observant:
                            "",
                        stubborn:
                            "",
                        loyal:
                            "",
                        ambitious:
                            ""
                    },
                    choices: [
                        {
                            text: "I feel the same way.",
                            next: "accept"
                        },
                        {
                            text: "I'm sorry, but I don't feel the same way.",
                            next: "reject"
                        }
                    ]
                },

                accept: {
                    speaker: "target",
                    text: "{target} bumps {target:possessive} forehead against {confessor}'s cheek. \"I've been *waiting* for you to say that.\"",
                    gestureText: "{target} pushes {target:possessive} nose into {confessor}'s fur, a happy, wordless purr crackling deep in {target:object} chest.",
                    // TODO: add personality text
                    effects: [
                        { type: "relationship", value: 20 },
                        {
                            type: "memory",
                            value: "mutual_confession",
                            importance: 5
                        },
                        {
                            type: "become_mates",
                            from: "confessor",
                            to: "target"
                        }
                    ]
                },

                reject: {
                    speaker: "target",
                    text: "{target}'s whiskers droop. \"I'm sorry, {confessor}. I don't feel the same way.\"",
                    gestureText: "{target} folds {target:possessive} ears and looks away. After a beat, {target:subject} looks at {confessor} and sadly shakes {target:possessive} head. {target} doesn't feel the same way.",
                    // TODO: add personality text
                    personalityText: {
                        bold:
                            "{target} frowns. \"I like you better as a friend. Sorry.\"",
                        gentle:
                            "\"I... don't feel the same way. I'm sorry.\" {target} brushes {target:possessive} shoulder against {confessor}'s as a comforting gesture. \"But I appreciate the courage it took to tell me this. I hope we can stay friends.\"",
                        curious:
                            "",
                        patient:
                            "",
                        helpful:
                            "",
                        wary:
                            "{target} hesitates, a small frown forming on {target:possessive} face. A heartbeat passes before {target} gathers the courage to say it: \"I'm sorry, {confessor}. I just-- we can't be together. I'm sorry.\"",
                        playful:
                            "{target} laughs. When {confessor} doesn't start laughing along with {target:object}, {target}'s face falls. \"Oh, you're serious?!\" Embarrassment flushes {target:possessive} ears red. \"Sorry, {confessor}, but ... I just like us better as friends.\"",
                        proud:
                            "{target} scoffs. \"You? And me? No way. Not even in your dreams.\"",
                        observant:
                            "{target} winces. \"Ah, I thought you'd say that...\"",
                        stubborn:
                            "",
                        loyal:
                            "\"I don't feel the same way,\" {target} admits. \"But I'll always be by your side no matter what.\"",
                        ambitious:
                            "\"I'm sorry, I can't be with you. There's just way too many logistics involved.\""
                    },
                    effects: [
                        { type: "relationship", value: -10 },
                        {
                            type: "memory",
                            value: "rejected_confession",
                            importance: 4
                        }
                    ]
                },

                secret: {
                    speaker: "confessor",
                    text: "{confessor} looks away and flattens {confessor:possessive} ears. \"Actually, maybe we can talk about it another time...\"",
                    gestureText: "{confessor} shakes {confessor:possessive}'s head after a moment, signaling *never mind* with {confessor:possessive} tail.",
                    // TODO: add personality text
                    effects: [
                        {
                            type: "memory",
                            value: "hidden_feelings",
                            importance: 2
                        }
                    ]
                }
            }
        },

        {
            id: "jealous_words",
            title: "Words That Sting",
            category: "drama",
            description:
                "{jealous_cat} overhears two clanmates laughing together and suspects the two left {jealous_cat:object} out on purpose.",
            requiresCats: 2,
            participants: ["jealous_cat", "clanmate"],
            decisionMaker: "jealous_cat",
            pairCooldown: 10,

            choices: [
                {
                    id: "confront",
                    text: "Confront the clanmates",
                    outcome:
                        "{jealous_cat} sets {jealous_cat:possessive} jaw and storms over to confront the two cats. Their laughter falls away as {jealous_cat}'s shadow passes over their loafing silhouettes. When {jealous_cat} confronts them, {clanmate} becomes defensive and accuses {jealous_cat} of eavesdropping. The conversation quickly devolves into an argument, further straining the relationship between {jealous_cat} and {clanmate}.",
                    effects: [
                        { type: "relationship", value: "negative" },
                        { type: "memory", value: "hurtful_argument", importance: 3 }
                    ]
                },
                {
                    id: "talk_privately",
                    text: "Talk privately with another clanmate",
                    outcome:
                        "After a heartbeat, {jealous_cat} flattens {jealous_cat:possessive} ears and turns away from the laughing clanmates, determined to keep {jealous_cat:possessive} hurt feelings in check. Later, {jealous_cat} meets with {confidant} to talk about what happened. {confidant} offers reassurance and a new perspective on the situation, soothing {jealous_cat} to some degree.",
                    effects: [
                        { type: "relationship", value: "positive" },
                        { type: "memory", value: "supportive_conversation", importance: 2 }
                    ]
                }
            ]
        },

        {
            id: "abandoned_kit",
            title: "A Cry in the Bracken",
            category: "clan_life",
            participants: ["patrol"],
            decisionMaker: "patrol",
            participantRequirements: { patrol: { minAge: 6 } },
            description:
                "A patrol hears a tiny cry from a patch of bracken. Inside lies a frightened kit, alone and shivering.",

            choices: [
                {
                    id: "bring_kit_home",
                    text: "Bring the kit to camp",
                    outcome:
                        "After a brief discussion over what to do next, {patrol} picks the kit up and brings them back to camp.",
                    effects: [
                        { type: "special_event", value: "rescue_kit" },
                        { type: "clan_log", text: "A patrol found a kit alone in the bracken." },
                        { type: "memory", value: "rescued_kit", importance: 4 }
                    ]
                },
                {
                    id: "search_area",
                    text: "Search for the kit's family",
                    outcome:
                        "The patrol searches the surrounding area for a sign of the kit's mother. When they return to the bracken, the kit is gone.",
                    effects: [
                        { type: "special_event", value: "search_for_family" }
                    ]
                }
            ]
        },

        {
            id: "broken_ground",
            title: "The Broken Ground",
            category: "danger",
            description:
                "The ground suddenly gives way with a rumble. Most of the patrol manages to scramble clear, but {victim} is barely hanging on, {victim:possessive} claws clinging to the rock.",

            requiresCats: 2,
            participants: ["rescuer", "victim"],
            decisionMaker: "rescuer",
            participantRequirements: {
                rescuer: { minAge: 12 },
                victim: { minAge: 6 }
            },
            pairCooldown: 30
        },
    ];

    // Admirer confrontation
    events.push({
        id: "known_admirer",
        title: "A Conversation About Feelings",
        description: "After learning that {confessor} has feelings for {target:object}, {target} asks for a private conversation.",
        category: "romance",
        participantType: "known_admirer_pair",
        requiresCats: 2,
        pairOnce: true,
        dialogue: {
            start: {
                speaker: "target",
                decisionMaker: "target",
                text: "{target} meets with {confessor} in a private corner of camp. \"So, I heard you have a crush on me?\"",
                gestureText: "{target} pads over to {confessor} and pokes them in the side with a forepaw to get {confessor:possessive} attention, then uses the same paw to draw a heart in the dirt. {target:subject} tilts {target:possessive} head quizzically, looking between the heart and {confessor}.",
                choices: [
                    { text: "Because I would like to get to know you better, too.", next: "accept" },
                    { text: "I care about you, but I don't feel that way.", next: "reject" }
                ]
            },
            accept: {
                speaker: "target",
                text: "{target} and {confessor} agree to spend more time together and see how their feelings develop.",
                effects: [
                    { type: "relationship", value: 10 },
                    { type: "refresh_crush", from: "confessor", to: "target" },
                    { type: "refresh_crush", from: "target", to: "confessor" },
                    { type: "memory", value: "admirer_conversation", importance: 3 }
                ]
            },
            reject: {
                speaker: "target",
                text: "{target} gently explains that the feelings aren't mutual. {confessor} listens, disappointed but grateful for an honest conversation.",
                gestureText: "{target} draws a line through the heart, shaking {target:possessive} head at {confessor}. {confessor} nods in understanding, looking disappointed.",
                // TODO: personality text
                effects: [
                    { type: "relationship", value: -15 },
                    { type: "clear_crush", from: "confessor", to: "target" },
                    { type: "memory", value: "rejected_confession", importance: 4 }
                ]
            }
        }
    });

    // Crush event (already have a mate)
    events.push({
        id: "unexpected_feelings",
        title: "Unexpected Feelings",
        description: "{admirer} has a mate but catches {admirer:reflexive} thinking about {interest}.",
        category: "romance",
        participantType: "outside_crush_pair",
        pairCooldown: 60,
        dialogue: {
            start: {
                speaker: "admirer",
                decisionMaker: "admirer",
                text: "{admirer} and {interest} have been spending more time together, and recently {admirer} cannot deny the flutter in {admirer:possessive} stomach whenever {interest} brings {admirer:object} {admirer:possessive} favorite prey. {admirer} can't help but wonder when the line blurred between friendship and... something more?",
                choices: [
                    { text: "Privately acknowledge the crush", next: "acknowledge" },
                    { text: "Ask to see {interest:object} in secret", next: "private_offer", requiresReciprocalCrush: true },
                    { text: "Let the feeling pass", next: "move_on" }
                ]
            },
            private_offer: {
                speaker: "admirer",
                decisionMaker: "interest",
                text: "“I want to spend more time with you, {interest}.” {admirer} admits to {interest}, ears flushed. “Do you think we could keep this between us?”",
                choices: [
                    { text: "Agree to see each other in secret", next: "private_accept" },
                    { text: "Turn down the offer", next: "acknowledge" }
                ]
            },
            private_accept: {
                speaker: "interest",
                text: "{admirer} and {interest} agree to meet in secret.",
                effects: [
                    { type: "add_crush", from: "admirer", to: "interest" },
                    { type: "secret_relationship" },
                    { type: "memory", value: "secret_relationship", importance: 4 }
                ]
            },
            acknowledge: {
                speaker: "admirer",
                text: "{admirer} admits to {admirer:reflexive} that the feelings for {interest} are real and keeps it private.",
                effects: [
                    { type: "add_crush", from: "admirer", to: "interest" },
                    { type: "memory", value: "outside_crush", importance: 3 }
                ]
            },
            move_on: {
                speaker: "admirer",
                text: "{admirer} decides to let the feeling go; {admirer:possessive} mate is more important than a silly, fleeting crush."
            }
        }
    });

    const CLAN_ARGUMENT = {
        id: "clan_argument",
        title: "Sharp Words",
        description: "A disagreement breaks out in camp.",
        pairCooldown: 12
    };
    const FRIENDSHIP_REASSESSMENT = {
        id: "friendship_reassessment", title: "More Than a Rival",
        description: "Two friends take a moment to talk about their recent arguments.", pairCooldown: 45
    };
    const CLAN_RECONCILIATION = {
        id: "clan_reconciliation",
        title: "A Quiet Apology",
        description: "Two clanmates have a chance to talk about their argument.",
        pairCooldown: 1
    };
    const CLAN_FIGHT = {
        id: "clan_fight",
        title: "A Fight in Camp",
        description: "A quarrel in camp turns physical.",
        pairCooldown: 18
    };
    const FIGHT_INSTIGATORS = new Set(["bold", "curious", "proud", "stubborn", "ambitious"]);
    const FIGHT_GRIEVANCES = {
        hurtful_rumor: "the rumor that {other} had mocked {instigator:object}",
        false_rumor: "a false rumor blamed on {other}",
        unfair_accusation: "{other}'s accusation that {instigator:subject} had spoiled a hunt",
        fresh_kill_dispute: "{other} calling {instigator:object} out over how fresh-kill was shared",
        unfair_medicine_den_accusation: "{other}'s public accusation about a death in the medicine cat's den",
        betrayal_of_care: "what {instigator:subject} had learned about {other}'s treatment of a patient",
        public_insult: "{other} insulting {instigator:object} in front of the Clan",
        patrol_credit: "{other} taking all the credit for a patrol"
    };

    function fightOpening(instigator, other, playerCatId) {
        const grievance = window.Relationships.enmityWith(instigator, other)?.grievances?.reduce((chosen, entry) =>
            !chosen || entry.strength > chosen.strength || (entry.strength === chosen.strength && entry.day >= chosen.day)
                ? entry : chosen, null);
        const template = grievance && FIGHT_GRIEVANCES[grievance.cause];
        const reason = template && getDialogueText(template, { instigator, other });
        const reasonText = reason ? `${instigator.name} was still angry about ${reason}.` : "";
        const privateReason = reasonText && grievance.privateOwnerId
            ? { ownerId: grievance.privateOwnerId, text: reasonText } : null;
        const context = privateReason || (grievance && !reasonText)
            ? `${instigator.name} was still holding a grudge against ${other.name}.`
            : reasonText || `${instigator.name}'s hostility toward ${other.name} boiled over.`;
        const action = `${instigator.name} sprang at ${other.name} by the fresh-kill pile.`;
        const publicOpening = `${context} ${action}`;
        return {
            publicOpening,
            privateReason,
            sceneOpening: privateReason?.ownerId === playerCatId ? `${reasonText} ${action}` : publicOpening
        };
    }

    function findClanFight(cats, playerCatId) {
        if (isEventOnCooldown(CLAN_FIGHT)) return null;
        const canInstigate = (cat, other) => cat.rank !== "Kit" && other.rank !== "Kit" &&
            [cat.personality, cat.secondaryPersonality].some(trait => FIGHT_INSTIGATORS.has(trait)) &&
            (window.Relationships.enmityWith(cat, other) || window.Relationships.hasHostileBond(cat, other));

        return selectClanConflict(cats, playerCatId, (first, second) => {
            if (!canPairExperienceEvent(CLAN_FIGHT, first, second)) return null;
            const firstCanInstigate = canInstigate(first, second);
            const secondCanInstigate = canInstigate(second, first);
            if (!firstCanInstigate && !secondCanInstigate) return null;

            const [instigator, other] = firstCanInstigate && (!secondCanInstigate || Math.random() < .5)
                ? [first, second] : [second, first];
            if (instigator.id !== playerCatId && Math.random() >= Math.min(1,
                ClanDiscipline.aggression(instigator, getCurrentDay()) * .8)) return null;
            return buildClanFight(instigator, other, playerCatId);
        });
    }

    function buildClanFight(instigator, other, playerCatId) {
        const { publicOpening, privateReason, sceneOpening } = fightOpening(instigator, other, playerCatId);
        const fight = { type: "clan_fight", publicOpening, privateReason };
        const playerAttacks = instigator.id === playerCatId;
        const playerDefends = other.id === playerCatId;
        const start = playerAttacks ? {
            speaker: "instigator", decisionMaker: "instigator",
            text: "{instigator} corners {other} by the fresh-kill pile. The quarrel is close to turning physical.",
            choices: [
                { text: "Walk away", next: "leave" },
                { text: "Keep it verbal", next: "argue" },
                { text: "Attack", next: "attack" }
            ]
        } : playerDefends ? {
            speaker: "instigator", decisionMaker: "other", text: sceneOpening,
            choices: [
                { text: "Defend yourself", next: "defend" },
                { text: "Retreat", next: "retreat" },
                { text: "Call for help", next: "help" }
            ]
        } : { speaker: "instigator", text: sceneOpening, effects: [fight] };
        return {
            participants: { instigator, other },
            event: {
                ...CLAN_FIGHT,
                dialogue: {
                    start,
                    leave: { text: "{instigator} walks away before either cat strikes." },
                    argue: { text: "{instigator} keeps arguing, but lets {other} leave.",
                        effects: [{ type: "discipline_argument", accused: "instigator", victim: "other" }] },
                    attack: { text: "{instigator} lunges at {other}.", effects: [fight] },
                    defend: { text: "{other} braces and fights back long enough to get clear.", effects: [fight] },
                    retreat: { text: "{other} backs away without striking back.", effects: [{ ...fight, response: "retreat" }] },
                    help: { text: "{other} calls for help instead of striking back.", effects: [{ ...fight, response: "help" }] }
                }
            }
        };
    }

    function findDisciplineStory(cats, playerCatId) {
        const state = game.getState();
        const guardians = cats.filter(cat => cat.age >= 12 && cat.rank !== "Prisoner");
        if (!guardians.length) return null;
        const scouts = cats.filter(cat => cat.rank === "Kit" || cat.rank === "Apprentice");
        const exiles = (state.exiledCats ?? []).filter(entry => entry.cat.alive);
        const contacts = (state.knownOutsiders ?? []).filter(entry => state.day - entry.day <= 180);
        const candidates = scouts.flatMap(cat => {
            if (ClanDiscipline.supervisedKit(cat, state.day)) return [];
            const kit = cat.rank === "Kit";
            const playmate = kit && scouts.find(other => other !== cat && other.rank === "Kit");
            const traits = [cat.personality, cat.secondaryPersonality];
            const restless = traits.some(trait => ["playful", "bold", "curious", "stubborn"].includes(trait));
            return [
                ...(restless ? [{ cat, kind: "prank" }] : []),
                ...(kit && restless ? [{ cat, kind: "sneaking" }] : []),
                ...(playmate && !ClanDiscipline.separated(state, cat, playmate) &&
                    game.relationship(cat, playmate) < -20 ? [{ cat, kind: "roughness", playmate }] : [])
            ];
        });
        for (const cat of cats.filter(cat => cat.rank !== "Kit")) {
            const outsider = [...exiles.filter(entry => game.relationship(cat, entry.cat) >= 40),
                ...contacts.filter(entry => entry.contactId === cat.id)].find(entry =>
                !cat.approvedOutsiderContacts?.includes(entry.cat.id));
            if (outsider) candidates.push({ cat, kind: "outsider", outsider: outsider.cat });
        }
        const available = candidates.filter(({ cat, kind }) => !isEventOnCooldown({ id: `discipline_${kind}` }) &&
            (cat.id === playerCatId || Math.random() < Math.min(1, .6 * ClanDiscipline.aggression(cat, state.day))));
        const selected = available[Math.floor(Math.random() * available.length)];
        if (!selected) return null;
        const { cat, kind, playmate, outsider } = selected;
        const witness = guardians.find(guardian => guardian !== cat && guardian.id !== playerCatId) ??
            guardians.find(guardian => guardian !== cat);
        if (!witness) return null;
        const scenes = {
            prank: ["A Hideaway Prank", "{actor} could tuck burrs into the clean bedding while the den is empty.",
                "Hide the burrs", "{witness} catches {actor} hiding burrs in the bedding."],
            sneaking: ["A Gap in the Camp Wall", "{actor} spots an opening just wide enough to slip out of camp.",
                "Sneak out", "{witness} catches {actor} slipping through the camp wall."],
            roughness: ["Too Rough", "During a game, {actor} lashes out verbally at {other}. There is still time to step back.",
                `Shove ${playmate?.name ?? "the other kit"}`, "{witness} sees {actor} shove {other}."],
            outsider: ["A Meeting at the Border", `${cat.name} has a chance to meet ${outsider?.name ?? "an outsider"} in secret.`,
                "Meet in secret", "{witness} sees {actor} meet an outsider without permission."]
        };
        const [title, description, action, outcome] = scenes[kind];
        const choices = [{ id: "leave", text: "Leave it alone", outcome: "{actor} decides to leave it alone." }, {
            id: "act", text: action, outcome, effects: [{ type: "discipline_misconduct", kind, outsiderId: outsider?.id }]
        }];
        if (outsider) choices.push({ id: "permission", text: "Ask the leader for permission", effects: [
            { type: "discipline_permission", outsiderId: outsider.id }
        ] });
        return { participants: { actor: cat, witness, ...(playmate ? { other: playmate } : {}) }, event: {
            id: `discipline_${kind}`, title, description, decisionMaker: "actor", npcChoice: "act", choices
        } };
    }

    const RECONCILIATION_TEMPERAMENT = {
        gentle: 3, patient: 3, loyal: 2, helpful: 2, observant: 1, playful: 1,
        curious: 1, bold: 0, ambitious: -1, wary: -1, proud: -2, stubborn: -2
    };

    function reconciliationTemperament(cat) {
        return RECONCILIATION_TEMPERAMENT[cat.personality] ?? 0;
    }

    function selectClanConflict(cats, playerCatId, describePair, includeKits = false) {
        const available = cats.filter(cat => cat.alive && (includeKits || cat.age >= 6) && !cat.quarantined);
        const candidates = [];
        for (const [index, first] of available.entries()) {
            for (const second of available.slice(index + 1)) {
                const scene = describePair(first, second);
                if (scene) candidates.push(scene);
            }
        }
        const playable = candidates.filter(scene => involvesPlayer(scene.participants, playerCatId));
        const pool = playable.length && Math.random() < .75 ? playable : candidates;
        return pool[Math.floor(Math.random() * pool.length)] ?? null;
    }

    function findClanArgument(cats, playerCatId) {
        if (isEventOnCooldown(CLAN_ARGUMENT)) return null;
        return selectClanConflict(cats, playerCatId, (first, second) => {
            if ((first.rank === "Kit") !== (second.rank === "Kit")) return null;
            if (!canPairExperienceEvent(CLAN_ARGUMENT, first, second)) return null;
            if (getCurrentDay() - lastPairEventDay(FRIENDSHIP_REASSESSMENT.id, first, second) < 7) return null;
            const firstBond = game.relationship(first, second);
            const secondBond = game.relationship(second, first);
            const mutualEnemies = window.Relationships.enmityWith(first, second) &&
                window.Relationships.enmityWith(second, first);
            const mutualRivals = window.Relationships.rivalriesWith(first, second).length &&
                window.Relationships.rivalriesWith(second, first).length;
            const friendlyRivals = mutualRivals && Relationships.rivalryTone(first, second) === "friendly" &&
                ![...Relationships.rivalriesWith(first, second), ...Relationships.rivalriesWith(second, first)]
                    .some(rivalry => rivalry.kind === "shared_crush");
            const grudge = window.Relationships.grudgeWith(first, second) || window.Relationships.grudgeWith(second, first);
            const tension = Math.min(firstBond, secondBond);
            if (friendlyRivals && !grudge) return null;
            if (!mutualEnemies && !mutualRivals && tension > (grudge || first.rank === "Kit" ? 20 : -60)) return null;

            const [instigator, other] = firstBond < secondBond ||
                (firstBond === secondBond && Math.random() < .5) ? [first, second] : [second, first];
            const opening = mutualEnemies
                ? '"I was handling this just fine, {other}. Why do you *always* have to interfere?"'
                : mutualRivals
                    ? '"Funny how you always have something to say when *I* get praised, {other}," {instigator} hisses, approaching {other}.'
                    : '{instigator} flattens {instigator:possessive} ears. "I asked for some space, {other}. Do you ever listen?"';
            const responder = instigator.id === playerCatId ? "instigator" : "other";
            const opponent = responder === "instigator" ? "other" : "instigator";
            const reconcileLine = responder === "instigator"
                ? '"... Sorry. That came out harsher than I meant."'
                : '"I *am* listening! No need to raise your voice—the whole camp will hear."';
            const bestFriends = Relationships.areBestFriends(first, second);
            const finish = (text, value, effect, gestureText) => ({
                speaker: responder, text, gestureText,
                effects: [
                    { type: "argument_standing", bond: value },
                    { type: "memory", value: "clan_argument", importance: 3, description: text, bestFriendsAtStart: bestFriends },
                    ...(effect ? [effect] : [])
                ]
            });
            const incidentId = getPairEventKey(CLAN_ARGUMENT.id, first, second) + "_" + getCurrentDay();
            return {
                participants: { instigator, other },
                event: {
                    ...CLAN_ARGUMENT,
                    dialogue: {
                        start: {
                            speaker: "instigator",
                            decisionMaker: responder,
                            clanConflict: "argument",
                            text: opening,
                            choices: [
                                { text: "Defuse the situation", next: "calm" },
                                { text: "Disengage and walk away", next: "leave" },
                                { text: responder === "instigator" ? "Press the accusation" : "Snap back", next: "escalate" }
                            ]
                        },
                        calm: finish(`{${responder}} lowered {${responder}:possessive} voice. ${reconcileLine} {${opponent}} sighed, conceding. At a quieter volume, the two agreed to give each other more space.`, 2,
                            null, `{${responder}} eased {${responder}:possessive} stance and signaled with {${responder}:possessive} tail for a pause. The two cats agreed to give each other more space.`),
                        leave: finish(`{${responder}} realized this conversation was going nowhere and stormed away mid-argument, leaving {${opponent}} to stew on the disrespectful exit.`, -2),
                        escalate: finish(`{${responder}} said {${opponent}} only ever cared about {${opponent}:reflexive} and how {${opponent}:subject} felt. {${opponent}} fired back that {${responder}} was the one making everything worse by not listening to what {${opponent}:subject} was saying. The argument carried across the camp, inviting curious eyes to witness it.`, -8, {
                            type: "argument_grievance", from: opponent, to: responder, incidentId
                        }, `{${responder}} bared {${responder}:possessive} teeth at {${opponent}} and lashed {${responder}:possessive} tail, making the accusation as clear as anything. Several cats across camp turned to look.`)
                    }
                }
            };
        }, true);
    }

    function findFriendshipReassessment(cats, playerCatId) {
        if (isEventOnCooldown(FRIENDSHIP_REASSESSMENT)) return null;
        return selectClanConflict(cats, playerCatId, (first, second) => {
            const bond = Math.min(game.relationship(first, second), game.relationship(second, first));
            if (bond < 60) return null;
            if (!canPairExperienceEvent(FRIENDSHIP_REASSESSMENT, first, second)) return null;
            const lastTalk = lastPairEventDay(FRIENDSHIP_REASSESSMENT.id, first, second) ?? -Infinity;
            const day = getCurrentDay();
            const argumentsByDay = new Map();
            for (const [cat, other] of [[first, second], [second, first]]) {
                for (const memory of cat.memories ?? []) {
                    if (memory.event !== "clan_argument" || !memory.participants?.includes(other.id) ||
                        memory.day <= lastTalk || day - memory.day < 0 || day - memory.day > 45) continue;
                    argumentsByDay.set(memory.day, argumentsByDay.get(memory.day) || memory.bestFriendsAtStart);
                }
            }
            if (argumentsByDay.size < 2 || day - Math.max(...argumentsByDay.keys()) > 14 ||
                (!Relationships.areBestFriends(first, second) && !Array.from(argumentsByDay.values()).some(Boolean))) return null;
            const [friend, other] = second.id === playerCatId ? [second, first] : [first, second];
            const competing = [Relationships.rivalriesWith(friend, other), Relationships.rivalriesWith(other, friend)]
                .flat().some(rivalry => rivalry.kind !== "shared_crush");
            const choices = [
                { text: competing ? "Agree to keep the competition friendly" : "Talk it through and make amends", next: "repair" },
                ...(competing ? [{ text: "Set the rivalry aside", next: "stepBack" }] : []),
                { text: "Ask for some space", next: "space" }
            ];
            const finish = (text, outcome) => ({ text, effects: [
                { type: "friendship_reassessment", outcome, argumentIds: [...argumentsByDay.keys()].map(argumentDay =>
                    `${getPairEventKey(CLAN_ARGUMENT.id, first, second)}_${argumentDay}`) },
                { type: "memory", value: "friendship_reassessment", importance: 3, description: text }
            ] });
            return { participants: { friend, other }, event: { ...FRIENDSHIP_REASSESSMENT, dialogue: {
                start: { speaker: "other", decisionMaker: "friend", clanConflict: "friendship", choices,
                    text: '“I miss how easy it was to sit beside you,” {other} tells {friend}. “Lately it feels like every little thing turns into an argument.”',
                    gestureText: "{other} settles beside {friend} and leaves a little space between their nests. {other:Subject} signals that {other:subject} misses how easy things used to be between them." },
                repair: finish(competing
                    ? "{friend} and {other} talk through what hurt. They still enjoy testing each other's skills, and agree to speak up before a joke turns into a jab."
                    : "{friend} and {other} talk through what hurt and agree to speak up sooner next time.", "repair"),
                stepBack: finish("{friend} tells {other} their friendship matters more than keeping score. They agree to give the rivalry a rest.", "stepBack"),
                space: finish("{friend} asks for some space. {other} agrees, though neither is sure how things will feel next time they talk.", "space")
            } } };
        }, true);
    }

    function findClanReconciliation(cats, playerCatId) {
        if (isEventOnCooldown(CLAN_RECONCILIATION)) return null;
        return selectClanConflict(cats, playerCatId, (first, second) => {
            const argumentDay = lastPairEventDay(CLAN_ARGUMENT.id, first, second);
            const lastAttempt = lastPairEventDay(CLAN_RECONCILIATION.id, first, second);
            const daysSince = getCurrentDay() - argumentDay;
            if (!Number.isFinite(argumentDay) || daysSince < 2 || daysSince > 10 || lastAttempt >= argumentDay) return null;

            const firstTemperament = reconciliationTemperament(first);
            const secondTemperament = reconciliationTemperament(second);
            if (Math.max(firstTemperament, secondTemperament) < 2 || firstTemperament + secondTemperament < 2) return null;
            const [peacemaker, clanmate] = firstTemperament >= secondTemperament ? [first, second] : [second, first];
            const incidentId = getPairEventKey(CLAN_ARGUMENT.id, first, second) + "_" + argumentDay;
            if (![first.id, second.id].includes(playerCatId) && ClanSocial.amendsPlanned(first, second, incidentId)) return null;
            return {
                participants: { peacemaker, clanmate },
                event: {
                    ...CLAN_RECONCILIATION,
                    dialogue: {
                        start: {
                            speaker: "peacemaker",
                            decisionMaker: "peacemaker",
                            clanConflict: "offer",
                            text: "{peacemaker} finds {clanmate} alone by the edge of camp. It's a quiet moment to bring up what happened.",
                            choices: [
                                { text: "Bring up the argument", next: "apology" },
                                { text: "Give {clanmate:object} more space", next: "leave" }
                            ]
                        },
                        apology: {
                            speaker: "peacemaker",
                            decisionMaker: "clanmate",
                            clanConflict: "accept",
                            text: '"I keep thinking about the way we left things, {clanmate}. I could have handled it better. Could we talk?"',
                            choices: [
                                { text: "Hear {clanmate:object} out", next: "reconcile" },
                                { text: "Say you still need time", next: "refuse" }
                            ]
                        },
                        reconcile: {
                            text: "{peacemaker} listens while {clanmate} explains what hurt. They agree to speak up sooner next time.",
                            effects: [
                                { type: "relationship", value: 7 },
                                { type: "argument_truce", incidentId },
                                { type: "memory", value: "clan_reconciliation", importance: 4 }
                            ]
                        },
                        leave: { text: "{peacemaker} decides to leave {clanmate} alone for now." },
                        refuse: {
                            text: "{clanmate} asks for more time. {peacemaker} respects that and gives {clanmate:object} space.",
                            effects: [{ type: "memory", value: "clan_reconciliation_deferred", importance: 2 }]
                        }
                    }
                }
            };
        });
    }

    function buildBrokenGround(event, { rescuer, victim }, candidates) {
        const rain = ["rain", "thunderstorm"].includes(ClanWeather.active(game.getState()));
        const slipping = game.chance(rain ? .65 : .35);
        const climbing = CatConditions.skill(rescuer, "climbing");
        const agility = CatConditions.skill(rescuer, "agility");
        const runner = ClanPatrols.role(candidates.filter(cat => cat !== rescuer && cat !== victim), "stamina")?.lead;
        const footing = slipping
            ? `${victim.name} is losing ${CatPronouns.get(victim).possessive} grip.`
            : `${victim.name} has found a ledge wide enough to brace ${CatPronouns.get(victim).possessive} hind paws on.`;
        const skillClue = Math.max(climbing, agility) >= 5
            ? `${rescuer.name} is steady even on steep ground.`
            : `${rescuer.name} has little practice on steep ground.`;
        const options = [
            ["reach", `Reach ${CatPronouns.get(victim).object} now`],
            ["scout", "Find a safer way down"]
        ];
        if (runner) options.push(["help", `Send ${runner.name} for help`]);
        const npcChoice = slipping && Math.max(climbing, agility) >= 5 ? "reach" :
            runner && !slipping && CatConditions.skill(runner, "stamina") >= 5 ? "help" : "scout";
        return {
            ...event,
            description: `${event.description} ${skillClue} ${footing}${rain ? " Rain is washing soil away from the slope. Another collapse could take both cats." : ""}`,
            npcChoice,
            choices: options.map(([id, text]) => ({
                id, text, effects: [{ type: "broken_ground_rescue", method: id, rain, slipping, runnerId: runner?.id }]
            }))
        };
    }

    function resolveBrokenGround({ method, rain, slipping, runnerId }, { rescuer, victim }) {
        if (!rescuer.alive || !victim.alive) return;
        const { getCat, chance, clamp, rand, logEvent, rememberEvent, recordCatEvent, tryDevelopCrush, resolveRescueDeaths, relationship } = game;
        const reach = method === "reach";
        const runner = method === "help" ? getCat(runnerId) : null;
        const climb = Math.max(CatConditions.skill(rescuer, "climbing"), CatConditions.skill(rescuer, "agility"));
        const scout = CatConditions.skill(rescuer, "agility");
        const footingRisk = slipping ? .08 : .015;
        const rainRisk = rain ? .025 : 0;
        const deathRisk = reach ? .07 + rainRisk - climb * .007 :
            footingRisk + rainRisk - (runner ? CatConditions.skill(runner, "stamina") : scout) * .004;
        const parts = [reach ? `${rescuer.name} reached over the edge for ${victim.name}.` :
            runner ? `${runner.name} ran to camp for help while ${rescuer.name} stayed with ${victim.name}.` :
                `${rescuer.name} searched for a way down to ${victim.name} without risking the crumbling edge.`];
        if (runner) {
            runner.energy = Math.max(0, runner.energy - 12);
        }

        if (rain && chance(reach ? .01 : .005)) {
            const results = resolveRescueDeaths([victim, rescuer], cat => `${cat.name} died when the rain-soaked slope collapsed.`);
            return [...parts, ...results.map(result => result.message)].join(" ");
        }

        if (reach && chance(clamp(.45 + rainRisk - climb * .035, .05, .65))) {
            rescuer.health = Math.max(1, rescuer.health - rand(5, 12));
            CatConditions.add(rescuer, "scrape", getCurrentDay(), logEvent);
            parts.push(`${rescuer.name} earned a scrape across ${CatPronouns.get(rescuer).possessive} pawpad when the earth shifted underneath ${CatPronouns.get(rescuer).object}.`);
        }
        if (chance(clamp(deathRisk, .01, .15))) {
            const loss = `${victim.name} lost ${CatPronouns.get(victim).possessive} grip and fell. ${rescuer.name} scrambled down to the bottom of the ridge and found ${victim.name} lying motionless, ${CatPronouns.get(victim).possessive} body broken by the fall.`;
            const [result] = resolveRescueDeaths([victim], () => loss, rescuer);
            rememberEvent(rescuer, result.revived ? "leader_life_lost" : "broken_ground_loss", {
                description: result.message, participants: [victim.id], importance: 5
            });
            return [...parts, result.message].join(" ");
        }

        const fractureChance = (reach ? .34 - climb * .024 : (slipping ? .55 : .12) - scout * .008) +
            (rain ? .12 : 0) - (runner ? CatConditions.skill(runner, "stamina") * .012 : 0);
        const fracture = chance(clamp(fractureChance, .05, .70));
        if (fracture) {
            victim.health = Math.max(1, victim.health - rand(12, 22));
            CatConditions.add(victim, "brokenLeg", getCurrentDay(), logEvent);
            victim.brokenGroundReturn = true;
            parts.push(`${victim.name} returned to camp with a broken leg.`);
        } else {
            parts.push(`${rescuer.name} brought ${victim.name} back safely.`);
            victim.rescueThanks = { rescuerId: rescuer.id, earliestDay: getCurrentDay() + 1 };
        }
        Relationships.adjustTrust(victim, rescuer, fracture ? 3 : 6);
        const victimHeldGrudge = Relationships.enmityWith(victim, rescuer);
        if (Relationships.rivalriesWith(victim, rescuer).length && chance(.12)) {
            Relationships.clearRivalries(victim, rescuer);
            parts.push(`After the rescue, ${victim.name} let go of ${CatPronouns.get(victim).possessive} rivalry with ${rescuer.name}.`);
        }
        if (victimHeldGrudge && chance(.05)) {
            Relationships.clearEnmity(victim, rescuer);
            parts.push(`After the rescue, ${victim.name} no longer saw ${rescuer.name} as an enemy.`);
        }
        const outcome = parts.join(" ");
        recordCatEvent("broken_ground_rescue", [rescuer, victim], { description: outcome, importance: 4 });
        if (!Relationships.enmityWith(victim, rescuer) && !Relationships.enmityWith(rescuer, victim)) {
            Relationships.setRelationship(victim, rescuer, relationship(victim, rescuer) + 4, relationship(rescuer, victim) + 4);
            tryDevelopCrush(victim, rescuer, 2);
        }
        return outcome;
    }

    function findRescueThanks(cats) {
        for (const victim of cats) {
            const pending = victim.rescueThanks;
            if (!pending || pending.earliestDay > getCurrentDay()) continue;
            const rescuer = game.getCat(pending.rescuerId);
            if (!rescuer) {
                delete victim.rescueThanks;
                continue;
            }
            if (!cats.includes(rescuer)) continue;
            const enemies = Relationships.enmityWith(victim, rescuer) || Relationships.enmityWith(rescuer, victim);
            const rivals = Relationships.rivalriesWith(victim, rescuer).length || Relationships.rivalriesWith(rescuer, victim).length;
            const line = enemies ? "I remember what you did for me. I'm still angry about what happened before." :
                rivals ? "You were steady up there. I would have slipped without you so thank you for that." :
                    game.relationship(victim, rescuer) >= 60 ? "I was so scared but hearing your voice helped me hold on." :
                        "I never got to thank you for coming after me so... thank you. I wouldn't be here if not for you.";
            return {
                participants: { victim, rescuer },
                event: {
                    id: "broken_ground_thanks", title: "After the Fall", decisionMaker: "victim", npcChoice: "thank",
                    description: `${victim.name} finds ${rescuer.name} alone near the camp entrance.`,
                    choices: [
                        { id: "thank", text: `Tell ${CatPronouns.get(rescuer).object} what the rescue meant`, description: `${victim.name} told ${rescuer.name}, “${line}”` },
                        { id: "quiet", text: "Leave it unspoken for now", description: `${victim.name} sat beside ${rescuer.name} for a while. Neither brought up the fall.` }
                    ].map(choice => ({ ...choice, effects: [{ type: "broken_ground_thanks", description: choice.description }] }))
                }
            };
        }
        return null;
    }

    function readyAfterFall(cat) {
        return cat.brokenGroundReturn && !cat.conditions?.some(condition => condition.id === "brokenLeg");
    }

    function resolveRescueThanks({ description }, { victim, rescuer }) {
        delete victim.rescueThanks;
        game.recordCatEvent("broken_ground_thanks", [victim, rescuer], { description, importance: 3 });
        return description;
    }

    function rememberReturnPatrol(cat, location) {
        delete cat.brokenGroundReturn;
        const description = `${cat.name} went back out on patrol after the fall, taking the route to ${location.name}.`;
        game.rememberEvent(cat, "broken_ground_return", { description, importance: 3 });
        game.logEvent("patrol", description);
    }

    function showRecoveredPatrolChoice(cat) {
        if (!game.eventSlot.hidden) return false;
        const limp = cat.permanentEffects?.includes("limp");
        showStoryEvent({
            title: "The First Patrol Back",
            description: limp ? `${cat.name}'s leg has healed with a limp. Windcut Ridge is steep, and Pinewood Trail offers gentler ground.` :
                `${cat.name}'s leg has healed. ${cat.name} can face Windcut Ridge again or ease back in on Pinewood Trail.`,
            decisionMaker: "cat",
            choices: [
                { id: "ridge", text: "Try Windcut Ridge again" },
                { id: "pinewood", text: "Take the gentler Pinewood Trail" }
            ]
        }, { cat }, choice => game.runPatrol(choice.id, true));
        return true;
    }

    const MATE_CONFLICT = {
        id: "mate_conflict",
        title: "Between Mates",
        description: "Two mates have a difficult conversation about their future together.",
        pairCooldown: 14
    };

    function findMateConflict(cats) {
        const living = new Map(cats.map(cat => [cat.id, cat]));
        let strained = null;
        for (const challenger of cats) {
            for (const mateId of challenger.relationships.mates) {
                const partner = living.get(mateId);
                if (!partner?.relationships.mates.includes(challenger.id) ||
                    !canPairExperienceEvent(MATE_CONFLICT, challenger, partner)) continue;

                const evidence = challenger.relationships.mateConcerns?.[mateId]?.pending;
                if (evidence) {
                    return buildMateConflict(challenger, partner, evidence, living.get(evidence.targetId)?.name);
                }
                const bond = game.relationship(challenger, partner);
                if (bond <= 10 && (!strained || bond < strained.bond)) {
                    strained = { challenger, partner, bond };
                }
            }
        }
        return strained ? buildMateConflict(strained.challenger, strained.partner) : null;
    }

    function buildMateConflict(challenger, partner, evidence, interestName) {
        const dialogue = {};
        const strongEvidence = evidence?.type === "relationship";
        const interest = interestName || "another cat";
        const subject = strongEvidence
            ? `you've been seeing ${interest} in secret`
            : `you have feelings for ${interest}`;

        const decision = (speaker, decisionMaker, text, phase, choices, response) => ({
            speaker, decisionMaker, text, choices, conflict: { phase, strongEvidence, response }
        });
        const choice = (text, next) => ({ text, next });

        function addResolution(response, text) {
            const stay = `${response}_stay`;
            const leave = `${response}_leave`;
            dialogue[response] = decision("challenger", "challenger", text, "stay", [
                choice("Ask to work things out", `${response}_ask`),
                choice("End the relationship", leave)
            ], response);
            dialogue[`${response}_ask`] = decision("challenger", "partner",
                "“I'd like to try to fix this,” {challenger} says. “Do you still want us to be mates?”",
                "stay", [choice("Try to stay together", stay), choice("End the relationship", leave)], response);

            const believed = response === "believed";
            const caught = response === "doubted";
            const admitted = response === "admitted";
            const effect = {
                type: "resolve_mate_conflict",
                trust: believed ? 3 : caught ? -18 : admitted ? (strongEvidence ? -10 : -4) : 6,
                suspicion: believed ? 0 : caught ? 3 : 0,
                endOutsideTie: admitted || caught,
                interestId: evidence?.targetId
            };
            dialogue[stay] = {
                speaker: "partner",
                text: admitted || caught
                    ? "{challenger} and {partner} decide to stay together. {partner} agrees to end the outside involvement."
                    : "{challenger} and {partner} decide to stay together and give each other another chance.",
                effects: [{ ...effect, bond: caught ? -5 : admitted ? 2 : 10 }]
            };
            dialogue[leave] = {
                text: "{challenger} and {partner} part ways. They are no longer mates.",
                effects: [{ ...effect, bond: -12, separate: true }]
            };
        }

        if (evidence) {
            dialogue.start = decision("challenger", "partner",
                `“I heard ${subject},” {challenger} says to {partner}. “I want to hear the truth from you.”`,
                "lie", [choice("Tell the truth", "admitted"), choice("Deny it", "denial")]);
            dialogue.denial = decision("partner", "challenger",
                "“There's nothing between us,” {partner} says. “You can believe me.”",
                "believe", [choice("Believe the denial", "believed"), choice("Question the denial", "doubted")]);
            addResolution("admitted", "“What you heard was true,” {partner} says after a long pause. “I'm sorry I kept it from you.”");
            addResolution("believed", "{challenger} accepts {partner}'s explanation. They still need to decide what they want from each other.");
            addResolution("doubted", "{challenger} finds the denial hard to believe. “If we're going to stay together, I need you to take this seriously.”");
        } else {
            addResolution("start", "“We barely speak anymore,” {challenger} tells {partner}. “Do you think there's anything left between us to save?”");
        }
        return { event: { ...MATE_CONFLICT, dialogue }, participants: { challenger, partner } };
    }

    function chooseMateConflictChoice(node, participants, choices) {
        const { challenger, partner } = participants;
        const { phase, strongEvidence, response } = node.conflict;
        const cat = participants[node.decisionMaker];
        const mate = cat === challenger ? partner : challenger;
        const concern = game.mateConcern(cat, mate);
        const trust = window.Relationships.trustToward(cat, mate);
        const suspicion = concern.suspicion;
        const bond = game.relationship(cat, mate);
        const loyalty = { loyal: 22, patient: 15, gentle: 12, helpful: 10, wary: -12, proud: -10, ambitious: -7 };
        const evasiveness = { proud: 25, wary: 20, ambitious: 17, stubborn: 12, bold: -10, gentle: -13, loyal: -22 };
        const skepticism = { wary: -20, observant: -15, stubborn: -10, patient: 8, gentle: 10, loyal: 8 };
        let score;
        if (phase === "lie") {
            const partnerSuspicion = game.mateConcern(challenger, partner).suspicion;
            score = 38 + (evasiveness[cat.personality] ?? 0) + bond * 0.12 +
                (50 - trust) * 0.2 - partnerSuspicion * 4 - (strongEvidence ? 18 : 0);
        } else if (phase === "believe") {
            score = 53 + (skepticism[cat.personality] ?? 0) + (trust - 50) * 0.65 +
                bond * 0.3 - suspicion * 12 - (strongEvidence ? 23 : 0);
        } else {
            const hurt = cat === challenger
                ? (response === "doubted" ? 26 : response === "admitted" ? (strongEvidence ? 19 : 10) : 0)
                : 0;
            score = 47 + (loyalty[cat.personality] ?? 0) + (trust - 50) * 0.35 + bond * 0.65 -
                (response === "believed" && cat === challenger ? 0 : suspicion * 5) - hurt;
        }
        const chance = Math.max(2, Math.min(98, score));
        const succeeds = Math.random() * 100 < chance;
        return choices[phase === "lie" ? Number(succeeds) : Number(!succeeds)];
    }

    // Get or initialize persistent story history
    function getStoryHistory() {
        const state = game?.getState();

        if (!state) {
            console.error("StoryEvents: Game state is unavailable.");
            return null;
        }

        if (!state.storyHistory) {
            state.storyHistory = {
                lastEventDay: -1,
                eventCooldowns: {},
                pairEvents: {}
            };
        }

        return state.storyHistory;
    }

    // Loadbearing current day function
    function getCurrentDay() {
        return game?.getState()?.day;
    }

    // Generate a consistent ID for a pair of cats
    // CatA + CatB = CatB + CatA
    function getPairEventKey(eventId, catA, catB) {
        const ids = [catA.id, catB.id].sort();

        return `${eventId}_${ids[0]}_${ids[1]}`;
    }

    function lastPairEventDay(eventId, catA, catB) {
        const previous = getStoryHistory()?.pairEvents[getPairEventKey(eventId, catA, catB)];
        return typeof previous === "object" ? previous?.day : previous;
    }

    function isGivingSpace(catA, catB, day = getCurrentDay()) {
        const daysSinceDefusing = day - lastPairEventDay("argument_defused", catA, catB);
        return daysSinceDefusing >= 0 && daysSinceDefusing < game.daysPerMoon;
    }

    function canPairExperienceEvent(event, catA, catB) {
        if (!event || !catA || !catB) return false;

        const state = game?.getState();
        const history = getStoryHistory();

        if (!state || !history) return false;

        if ((event.id === CLAN_ARGUMENT.id || event.id === CLAN_FIGHT.id) && isGivingSpace(catA, catB)) return false;
        if (event.id === CLAN_FIGHT.id && ClanDiscipline.separated(state, catA, catB)) return false;

        const key = getPairEventKey(event.id, catA, catB);
        const previous = history.pairEvents[key];

        if (previous === undefined) return true;

        if (event.pairOnce) return false;

        if (event.pairCooldown) {
            const lastDay = typeof previous === "object"
                ? previous.day
                : previous;

            if (state.day - lastDay < event.pairCooldown) return false;
            if (event.id !== "moonlit_confession") return true;
            const mutual = hasRomanticFeelings(catA, catB) && hasRomanticFeelings(catB, catA);
            const bond = Math.min(game.relationship(catA, catB), game.relationship(catB, catA));
            if (previous.mutual == null) {
                return (mutual && mutualCrushSince(catA, catB) > lastDay) || bond >= 65;
            }
            return (mutual && !previous.mutual) || bond >= previous.bond + 10;
        }

        return true;
    }

    // helper for non-confession events
    function areParticipantsEligible(event, participants) {
        if (!event.pairOnce && !event.pairCooldown) {
            return true;
        }

        const cats = Array.isArray(participants)
            ? participants
            : Object.values(participants || {});

        for (let i = 0; i < cats.length; i++) {
            for (let j = i + 1; j < cats.length; j++) {
                if (!canPairExperienceEvent(event, cats[i], cats[j])) {
                    return false;
                }
            }
        }

        return true;
    }

    // Record pair history for every combination
    // of participants in an event
    function recordEventParticipants(event, participants) {
        if (!event || !participants) return;

        // Only track events that explicitly request pair history.
        if (!event.pairOnce && !event.pairCooldown) return;

        const cats = Array.isArray(participants)
            ? participants
            : Object.values(participants);

        const uniqueCats = cats.filter((cat, index) =>
            cat &&
            cats.findIndex(other => other?.id === cat.id) === index
        );

        // Record every unique pair.
        for (let i = 0; i < uniqueCats.length; i++) {
            for (let j = i + 1; j < uniqueCats.length; j++) {
                recordPairEvent(
                    event.id,
                    uniqueCats[i],
                    uniqueCats[j]
                );
            }
        }
    }

    function canTriggerEvent() {
        const state = game?.getState();
        const history = getStoryHistory();

        if (!state || !history) return false;

        return (
            state.day - history.lastEventDay >= STORY_EVENT_BUFFER
        );
    }

    // Check individual event cooldowns
    function isEventOnCooldown(event) {
        const state = game?.getState();
        const history = getStoryHistory();

        if (!history) {
            return false;
        }

        const lastDay = history.eventCooldowns[event.id];

        if (lastDay === undefined) {
            return false;
        }

        const cooldown = EVENT_COOLDOWNS[event.id] || 0;

        return state.day - lastDay < cooldown;
    }

    // Record that an event has started
    function recordEvent(event) {
        const state = game?.getState();
        const history = getStoryHistory();

        if (!history) {
            return;
        }

        history.lastEventDay = state.day;
        history.eventCooldowns[event.id] = state.day;
    }

    // Record an interaction between two cats
    function recordPairEvent(eventId, catA, catB) {
        const state = game?.getState();
        const history = getStoryHistory();

        if (!history || !catA || !catB) return;

        const key = getPairEventKey(eventId, catA, catB);

        history.pairEvents[key] = {
            day: state.day
        };
        if (eventId === "moonlit_confession") {
            history.pairEvents[key].mutual = hasRomanticFeelings(catA, catB) && hasRomanticFeelings(catB, catA);
            history.pairEvents[key].bond = Math.min(game.relationship(catA, catB), game.relationship(catB, catA));
        }
    }

    // Roll for an event on a day when the game
    // decides to check for one
    function shouldTriggerEvent() {
        return Math.random() < EVENT_CHANCE;
    }

    // Return a random event, optionally excluding
    // events that cannot currently happen
    function getRandomEvent(availableEvents = events) {
        if (availableEvents.length === 0) {
            return null;
        }

        const index = Math.floor(
            Math.random() * availableEvents.length
        );

        return availableEvents[index];
    }

    // Select living cats to participate in an event
    function selectParticipants(event, cats, playerCatId) {
        const living = cats.filter(cat => cat && cat.alive !== false);

        const shuffle = array => {
            const shuffled = [...array];

            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }

            return shuffled
        }

        if (event.participantType === "footprints_patrol") {
            const patrol = shuffle(living.filter(cat => cat.age >= 6 && cat.health > 20 && cat.energy > 15)).slice(0, 3);
            return patrol.length ? Object.fromEntries(patrol.map((cat, index) => [`patrol${index + 1}`, cat])) : null;
        }

        if (event.participantType === "outside_crush_pair") {
            const candidates = living.flatMap(admirer => {
                if (admirer.age < 12) return [];
                if (!living.some(cat => admirer.relationships?.mates?.includes(cat.id))) return [];

                return living.filter(interest =>
                    interest.age >= 12 &&
                    game.canStartCrush(admirer, interest) &&
                    (admirer.relationships[interest.id] ?? 0) >= 25 &&
                    (interest.sex === "male" ? admirer.attractionToMales : admirer.attractionToFemales) > 0 &&
                    canPairExperienceEvent(event, admirer, interest)
                ).map(interest => ({ admirer, interest }));
            });
            return shuffle(candidates)[0] || null;
        }

        if (event.participantType === "known_admirer_pair") {
            const candidates = living.flatMap(target => {
                if (target.age < 12) return [];
                const rumors = target.relationships?.knownGossip || [];
                return living.filter(confessor =>
                    confessor.id !== target.id && confessor.age >= 12 &&
                    hasRomanticFeelings(confessor, target) &&
                    rumors.some(rumor => rumor.type === "crush" &&
                        rumor.subjectId === confessor.id && rumor.targetId === target.id) &&
                    canPairExperienceEvent(event, confessor, target)
                ).map(confessor => ({ confessor, target }));
            });
            return shuffle(candidates)[0] || null;
        }

        // Select a pair where one cat has a crush on the other
        if (event.participantType == "confession_pair") {
            const candidates = living.flatMap(confessor => {
                // Cats who already have mates cannot confess
                if (
                    confessor.age < 12 ||
                    confessor.relationships?.mates?.length > 0
                ) {
                    return [];
                }

                return living
                    .filter(target =>
                        hasRomanticFeelings(confessor, target) &&
                        game.canBecomeMates(confessor, target) &&
                        !(target.relationships?.mates?.length > 0) &&
                        (!event.mutualOnly || readyForMutualConfession(confessor, target)) &&

                        // Prevent repeated confessions between this pair.
                        canPairExperienceEvent(
                            event,
                            confessor,
                            target
                        )
                    )
                    .map(target => ({ confessor, target }));
            });

            if (candidates.length === 0) {
                return null;
            }

            return shuffle(candidates)[0];
        }

        // Select cats and assign explicit participant roles
        const roles = event.participants;
        const required = event.requiresCats || roles?.length || 1;

        if (living.length < required) {
            return null;
        }

        const candidates = shuffle(living);
        const selected = [];

        // Try eligible assignments so a cat needed for one role is not
        // accidentally used in another, and pair cooldowns remain respected.
        function assignParticipant(index) {
            if (index === required) {
                return areParticipantsEligible(event, selected);
            }

            const requirements = event.participantRequirements?.[roles?.[index]] || {};

            for (const cat of candidates) {
                if (selected.includes(cat)) continue;
                if (requirements.minAge !== undefined && cat.age < requirements.minAge) continue;
                if (requirements.ranks && !requirements.ranks.includes(cat.rank)) continue;

                selected.push(cat);
                if (assignParticipant(index + 1)) return true;
                selected.pop();
            }

            return false;
        }

        if (!assignParticipant(0)) return null;

        // If the event defines roles, return an object keyed by role
        if (Array.isArray(roles)) {
            return Object.fromEntries(
                roles.map((role, index) => [role, selected[index]])
            );
        }

        // Otherwise, keep the existing array format
        return selected;

    }

    // Determine whether player is involved in an event
    function involvesPlayer(participants, playerCatId) {
        const cats = Array.isArray(participants)
            ? participants
            : Object.values(participants || {});

        return cats.some(cat => cat && cat.id === playerCatId);
    }

    function hasPersonality(cat, ...personalities) {
        return Boolean(
            cat &&
            personalities.includes(cat.personality)
        );
    }

    function hasRomanticFeelings(cat, other) {
        if (!cat || !other || cat.id === other.id) return false;
        return cat.relationships?.crushes?.includes(other.id) ||
            (cat.relationships?.secretPartners?.[other.id] != null &&
                other.relationships?.secretPartners?.[cat.id] != null);
    }

    function mutualCrushSince(a, b) {
        return Math.max(a.relationships.crushStartDays?.[b.id] ?? getCurrentDay(),
            b.relationships.crushStartDays?.[a.id] ?? getCurrentDay());
    }

    function readyForMutualConfession(a, b) {
        return a?.relationships?.crushes?.includes(b?.id) && b?.relationships?.crushes?.includes(a.id) &&
            getCurrentDay() - mutualCrushSince(a, b) >= 5 &&
            Math.min(game.relationship(a, b), game.relationship(b, a)) >= 50;
    }

    function findMutualConfession(cats, playerCatId) {
        const confession = events.find(event => event.id === "moonlit_confession");
        if (isEventOnCooldown(confession)) return null;
        const event = { ...confession, mutualOnly: true };
        const participants = selectParticipants(event, cats, playerCatId);
        return participants ? { event, participants } : null;
    }

    function playerConfession(player, clanmate) {
        const event = events.find(entry => entry.id === "moonlit_confession");
        if (player.quarantined || clanmate.quarantined || !game.canBecomeMates(player, clanmate) ||
            player.relationships.mates.length || clanmate.relationships.mates.length ||
            !hasRomanticFeelings(player, clanmate) || !canPairExperienceEvent(event, player, clanmate)) return null;
        return { ...event, dialogue: { ...event.dialogue, start: event.dialogue.confession } };
    }

    // Determines npc dialogue choices
    function chooseNpcDialogueChoice(node, participants) {
        if (!node || !node.choices?.length) return null;
        if (node.conflict) return chooseMateConflictChoice(node, participants, node.choices);
        if (node.clanConflict) return chooseClanConflictChoice(node, participants);

        const decisionMaker = participants[node.decisionMaker];

        if (!decisionMaker) return node.choices[0];

        // The confessor decides whether to confess
        if (node.decisionMaker === "confessor") {
            const confessor = participants.confessor;

            let chance = 0.8;

            if (hasPersonality(confessor, "bold")) {
                chance += 0.15;
            }

            if (hasPersonality(confessor, "wary")) {
                chance -= 0.3;
            }

            if (hasPersonality(confessor, "stubborn")) {
                chance += 0.1;
            }
            if (readyForMutualConfession(confessor, participants.target)) chance += .12;

            const shouldConfess = Math.random() < chance;

            const destination = shouldConfess
                ? "confession"
                : "secret";

            return node.choices.find(
                choice => choice.next === destination
            );
        }

        // The target decides whether to return the feelings
        if (node.decisionMaker === "target") {
            const confessor = participants.confessor;

            const reciprocates = hasRomanticFeelings(decisionMaker, confessor);

            const destination = reciprocates ? "accept" : "reject";

            return node.choices.find(
                choice => choice.next === destination
            );
        }

        // Fallback for other NPC dialogue
        return node.choices[
            Math.floor(Math.random() * node.choices.length)
        ];
    }

    function chooseClanConflictChoice(node, participants) {
        const cat = participants[node.decisionMaker];
        const temperament = reconciliationTemperament(cat);
        const roll = Math.random();
        let destination;
        if (node.clanConflict === "argument") {
            const calmChance = .38 + temperament * .09;
            const escalation = Math.min(1 - calmChance, (1 - calmChance - .27) *
                ClanDiscipline.aggression(cat, getCurrentDay()));
            destination = roll < calmChance ? "calm" : roll < 1 - escalation ? "leave" : "escalate";
        } else if (node.clanConflict === "friendship") {
            const trust = Relationships.trustToward(cat, participants.other);
            const repair = .61 + temperament * .07 + (trust - 50) * .006;
            destination = roll < repair ? "repair" : roll < repair + .19 && node.choices.some(choice => choice.next === "stepBack")
                ? "stepBack" : "space";
        } else if (node.clanConflict === "offer") {
            destination = roll < .65 + temperament * .08 ? "apology" : "leave";
        } else {
            const bond = game.relationship(cat, participants.peacemaker);
            destination = roll < .62 + temperament * .08 + bond * .002 ? "reconcile" : "refuse";
        }
        return node.choices.find(choice => choice.next === destination);
    }

    function availableChoices(node, participants) {
        return (node.choices || []).filter(choice =>
            !choice.requiresReciprocalCrush ||
            participants.interest.relationships.crushes.includes(participants.admirer.id)
        );
    }

    function getParticipant(participants, name) {
        if (Array.isArray(participants)) {
            const roles = {
                confessor: 0,
                target: 1,
                rescuer: 0,
                victim: 1,
                jealous_cat: 0,
                clanmate: 1
            };

            const index = roles[name] ?? Number(name);

            return participants[index] || null;
        }

        return participants?.[name] || null;
    }

    // add dialogue variation depending on speaker's personality
    function getDialogueText(node, participants) {
        const isString = typeof node === "string";

        const speaker = isString
            ? null
            : getParticipant(participants, node.speaker);

        let text = isString ? node : node.text || "";

        if (!isString && speaker && node.personalityText) {
            const variation = node.personalityText[speaker.personality];

            if (Array.isArray(variation)) {
                const index = Math.floor(Math.random() * variation.length);
                text = variation[index] || text;
            } else if (variation) {
                text = variation;
            }
        }

        return CatPronouns.format(text, role => getParticipant(participants, role));
    }

    const usesGestures = cat => cat?.senses?.hearing === "absent";

    function formatStoryLine(node, participants, speaker = getParticipant(participants, node?.speaker)) {
        const line = usesGestures(speaker) && node?.gestureText ? node.gestureText : node;
        const text = getDialogueText(line, participants);
        return usesGestures(speaker)
            ? text.replace(/"([^"\n]+)"|“([^”\n]+)”/g, (quote, straight, curly) => `‹${straight ?? curly}›`)
            : text;
    }

    function eventCue(participants, speaker) {
        const cats = [...new Set(Object.values(participants ?? {}).filter(Boolean))];
        const receiver = cats.find(cat => cat !== speaker && usesGestures(cat));
        if (!usesGestures(speaker) && !receiver) return "";
        const cat = usesGestures(speaker) ? speaker : receiver;
        const touch = SensoryAccess.activeCue(cat) === "touch" ||
            (cat === speaker ? cats.some(other => other !== cat && other.senses?.vision === "absent") :
                speaker?.senses?.vision === "absent");
        if (cat === speaker) {
            return touch && cats.some(other => other !== cat)
                ? `${cat.name} signals with gentle taps and shifts in posture.`
                : `${cat.name} communicates with tail flicks, paw signals, and shifts in posture.`;
        }
        if (speaker) {
            return touch
                ? `${speaker.name} gets ${cat.name}'s attention with a gentle tap.`
                : `${speaker.name} faces ${cat.name} and uses clear paw and tail signals.`;
        }
        return touch
            ? `${cat.name} relies on touch cues during the scene.`
            : `${cat.name} watches for paw signals and tail flicks.`;
    }

    const CLANMATE_CONVERSATIONS = {
        enemies: {
            greetings: ["{player}.", "You can sit here, just don't bother me.", "Yes?", "What do you want? I'm kind of busy.", `{clanmate} looks up from {clanmate:possessive} work, nose wrinkling at the sight of {player} as though {clanmate:subject} just smelled something awful. Realizing {player} isn't going away, {clanmate:subject} sighs and says, "Do you need something?"`],
            stay: "{player} and {clanmate} manage to spend time together without quarrel.",
            leave: '"That’s enough for today." {clanmate} moves to the other side of camp.'
        },
        strained: {
            greetings: ["All right, {player}. We can talk for a bit.", "I'm still thinking about how things have been between us."],
            stay: "{player} and {clanmate} stick to camp news and part on easier terms.",
            leave: '"Fair enough." {clanmate} gives {player} some room.'
        },
        rivals: {
            greetings: ["Still keeping score, {player}?", "I suppose we can call a truce until the sun moves."],
            stay: "{player} and {clanmate} trade stories about their last outing, each trying to top the other.",
            leave: '"I’ll catch up with you later." {clanmate} gives a quick tail flick.'
        },
        mates: {
            greetings: ["There you are. I saved you a spot next to me.", "I've been looking forward to a little time with you."],
            stay: "{player} and {clanmate} lean against each other and talk until camp stirs again.",
            leave: '"Find me when you’re done." {clanmate} brushes against {player} on the way past.'
        },
        family: {
            greetings: ["Come sit with me, {player}! I haven't seen you since sunup.", "It feels like ages since we had a quiet moment together."],
            stay: "{player} and {clanmate} catch up and trade memories from the past.",
            leave: '"I’ll look for you later." {clanmate} watches {player} go.'
        },
        friends: {
            greetings: ["I was hoping you'd come by, {player}.", "You always find me in this spot. Here, come sit!"],
            stay: "{player} and {clanmate} swap stories until they both lose track of time.",
            leave: '"I’ll save the good part of that story, then." {clanmate} settles back down.'
        },
        crush: {
            greetings: ["Oh, {player}. I was hoping we'd get a moment together.", "Stay a little, if you like. I don't have anywhere else to be.", "I saved you a spot. Seemed like somewhere you'd want to sit."],
            stay: "{player} and {clanmate} linger together a little longer than either planned.",
            leave: '"Oh. Maybe another time." {clanmate} looks toward the camp entrance.'
        },
        playerCrush: {
            greetings: ["Hey, {player}. Want to sit for a bit?", "Oh, hello. Did you come to take a break too?"],
            stay: "{clanmate} talks easily while {player} tries to think of something clever to say.",
            leave: '"See you later, {player}."'
        },
        familiar: {
            greetings: ["Hello, {player}. There’s room here.", "Want to take a break with me, {player}?"],
            stay: "{player} and {clanmate} spend a little time catching up.",
            leave: '"See you around." {clanmate} stretches out again.'
        },
        neutral: {
            greetings: ["Hello, {player}. How has your day been?", "Are you between duties too, {player}?"],
            stay: "{player} and {clanmate} talk about how their day has been.",
            leave: '"Maybe another time." {clanmate} returns to {clanmate:possessive} own affairs.'
        }
    };
    const CLANMATE_PERSONALITY_LINES = {
        bold: ["I've been wondering what's on the other side of the mountain. One day I'm going to find out.", "If there's something on your mind, just say it!"],
        gentle: ["Tell me how you're holding up. I've got time.", "We can sit somewhere quieter if that's better for you."],
        curious: ["I found the oddest set of tracks today. Want to help me figure them out?", "I've got a question about the last patrol we went on together. Would you hear me out?"],
        patient: ["We've got until the stars come out. Take your time.", "Wait -- there's still time before the next patrol, what did you want to talk about?"],
        helpful: ["Oh! I was just sorting out the new bedding. Want some fresh moss for your nest?", "I can make room for you on this side of the den if you'd like."],
        wary: ["Let's talk somewhere more private.", "I'd rather talk here, where we can see who's coming."],
        playful: ["Settle something for me. How many mice could you carry at once?", "I promise to keep my terrible mouse impression to myself."],
        proud: ["You should have seen the hunting trail I picked up this morning.", "I know my work speaks for itself. So what did you want to talk about?"],
        observant: ["I saw two sparrows on the bramble wall this morning. They went completely quiet right before the patrol got back. Interesting, isn't it?", "The camp's nearly empty at this hour. We won't be interrupted."],
        stubborn: ["I still say the west trail is quicker. You got time to hear my case?", "You have your views and I have mine. I can live with that for a while."],
        loyal: ["Tell me how your patrol went. Some other cats were talking about it, but I wanted to hear it from you.", "I'll hear out whatever you have to say."],
        ambitious: ["I've been working on my tracking lately. What are you practicing these days?", "I have to get back to my duties soon but I guess I have a few moments to spare."]
    };

    const CLANMATE_CHAT_LINES = {
        bold: ["I nearly jumped the stream today. Next time, I reckon I’ll make it.", "I took the steep path home. You should come with me sometime."],
        gentle: ["I made a little room by the den for anyone who needed quiet.", "One of the kits was missing home today. We sat together for a while."],
        curious: ["I found a feather I couldn’t place. What bird do you think it came from?", "I keep thinking about a trail that ended halfway across a stone."],
        patient: ["I spent a while watching the light move across the clearing.", "Some days you have to sit still before you can see what needs doing."],
        helpful: ["I helped carry moss this morning. The dens are a bit softer now.", "I looked in on the elders earlier. They had plenty to tell me."],
        wary: ["The camp sounds different when every other cat has gone out.", "I’ve been keeping an eye on the bramble wall. Something moved there at dawn."],
        playful: ["I tried to catch my own shadow. It cheated.", "Someone told me to act my age. I asked which age they meant."],
        proud: ["I spotted the trail before anyone else did. I’m still pleased about that.", "I’ve been working on my footwork. It’s starting to show."],
        observant: ["The birds went quiet before the first patrol came home. I wonder what passed through.", "You can tell who’s on lookout by the sound of their paws."],
        stubborn: ["I tried that shortcut again. I still think it’s quicker.", "I moved my nest back where it was. It worked fine there before."],
        loyal: ["I waited to hear how the others did before I settled in.", "Camp feels better once I’ve seen everyone come home."],
        ambitious: ["I’ve been thinking about what I’d do if I led the next patrol.", "I want the Clan to know they can count on me for more than errands."]
    };

    const CLANMATE_REACTIONS = {
        close: {
            joke: ["{clanmate} laughs, then makes {player} tell it again.", "{clanmate} tries to add to the joke and loses track of the punch line."],
            listen: ["{clanmate} stays close and lets the silence last.", "{clanmate} lowers {clanmate:possessive} voice and goes on."]
        },
        mates: {
            joke: ["{clanmate} nudges {player}. “You say that every time. It still gets me.”", "{clanmate} laughs into {player:possessive} shoulder so the rest of camp won’t hear."],
            listen: ["{clanmate} leans against {player} and keeps talking.", "{clanmate} brushes {player:possessive} paw with {clanmate:possessive} own. “I needed that.”"]
        },
        crush: {
            joke: ["{clanmate} laughs and glances over to see whether {player} is laughing too.", "{clanmate} starts laughing a moment before {player} gets to the punch line."],
            listen: ["{clanmate} hesitates, then tells {player} one more thing.", "{clanmate} smiles at {player} and takes a moment to find the next words."]
        },
        playerCrush: {
            joke: ["{player} rushes the punch line. {clanmate} laughs anyway.", "{clanmate} adds a punch line of {clanmate:possessive} own, and {player} forgets the next joke."],
            listen: ["{player} listens closely while {clanmate} talks.", "{player} nearly misses a question while watching {clanmate} speak."]
        },
        guarded: {
            joke: ["{clanmate} nearly smiles. “You almost got me.”", "{clanmate} snorts. “Was that the whole joke?”", "{clanmate} laughs politely."],
            listen: ["{clanmate} keeps to camp news and leaves a little space between them.", "{clanmate} watches the clearing and finishes the thought before getting up."]
        },
        neutral: {
            joke: ["{clanmate} lets out a quick laugh. “I should have seen that coming.”", "{clanmate} takes a moment to get it, then grins."],
            listen: ["{clanmate} pauses, then carries on with the story.", "{clanmate} thanks {player} for the company."]
        }
    };

    function pickClanmateLine(lines) {
        return lines[Math.floor(Math.random() * lines.length)];
    }

    function clanmateCircumstance(clanmate, player, cautious) {
        const state = game.getState();
        if (clanmateIsGrieving(clanmate, state.day)) {
            return ["It’s been a quiet day for me.", "I’m taking today a little at a time."];
        }
        if (clanmate.hunger >= 65) {
            return ["I’ve been thinking more about the prey pile than anything else.", "I hope the next patrol brings something back."];
        }
        if (clanmate.energy < 25) {
            return ["My paws need a rest.", "I’m glad to be off my feet for a moment."];
        }
        if (clanmate.pregnancy) {
            return ["I need more feathers for my nest, I think.", "I wonder when the kits will come."]
        }
        if (clanmate.age < 6) {
            return ["I almost caught a leaf bigger than my head today!", "How many days are left until I can leave the nursery?", "Did you want to play moss-ball with me?"];
        }
        if (cautious) return null;
        if (clanmate.mentorId === player.id && clanmate.rank === "Apprentice") {
            return ["I tried what you showed me. It went better the second time.", "I’ve been thinking about our last lesson."];
        }
        if (player.mentorId === clanmate.id && player.rank === "Apprentice") {
            return ["How have you been getting on since our last lesson?", "I noticed you’ve been making time to practice."];
        }
        return null;
    }

    function clanmateIsGrieving(clanmate, day) {
        return clanmate.griefUntilDay > day && (clanmate.griefStartsDay ?? day) <= day;
    }

    function clanmateConversationTone(clanmate, player) {
        const bond = game.relationship(clanmate, player);
        if (window.Relationships.enmityWith(clanmate, player)) return "enemies";
        if (bond <= -20) return "strained";
        if (Relationships.rivalriesWith(clanmate, player).length && Relationships.rivalryTone(clanmate, player) !== "friendly") return "rivals";
        if (clanmate.relationships?.mates?.includes(player.id)) return "mates";
        if (game.areCloseRelatives(clanmate, player)) return "family";
        if (hasRomanticFeelings(clanmate, player)) return "crush";
        if (hasRomanticFeelings(player, clanmate)) return "playerCrush";
        if (clanmate.relationships?.bestFriends?.includes(player.id) || bond >= 65) return "friends";
        return bond >= 25 ? "familiar" : "neutral";
    }

    function clanmateActivityLine(activity, tone, clanmate, cautious) {
        if (activity === "practice") {
            if (tone === "rivals" || clanmate.personality === "ambitious") {
                return pickClanmateLine(["Let’s see who can get closer without being heard.", "Hey, show me that move again. I want to see if I can match it."]);
            }
            if (cautious) return "We can practice. Keep to your side of the track.";
            if (tone === "crush" || tone === "mates") return "Show me again. I like watching how you do it.";
            if (["patient", "gentle", "helpful"].includes(clanmate.personality)) return "Take your time. We’ve got enough daylight for another try.";
            return pickClanmateLine(["That was better.", "See if you can place that next paw just as softly."]);
        }
        if (activity === "prey") {
            if (cautious) return "Half each. That’s fair.";
            if (clanmate.hunger >= 65) return "Thanks. I’ve been waiting for a bite all day.";
            if (tone === "mates" || tone === "crush") return "Come sit closer. We can eat here together.";
            return pickClanmateLine(["Here, we’ll split it.", "You can have the first bite."]);
        }
        if (cautious) return "One round, then we call it even.";
        if (["playful", "bold"].includes(clanmate.personality)) return "Bet you can’t catch it before it hits the wall!";
        if (clanmate.age < 6) return pickClanmateLine(["Look how far I can roll it!", "Wait! This one’s mine to catch."]);
        return pickClanmateLine(["Careful, it’s getting away!", "Your turn. I’ll roll it as slowly as I can."]);
    }

    function rememberRivalPatrol(first, second) {
        const rivals = Relationships.rivalriesWith(first, second).length ||
            Relationships.rivalriesWith(second, first).length;
        if (!rivals || first.memories?.some(memory => memory.event === "rival_patrol" &&
            memory.day === getCurrentDay() && memory.participants?.includes(second.id))) return;
        game.recordCatEvent("rival_patrol", [first, second], {
            description: `${first.name} and ${second.name} put their rivalry aside long enough to complete a patrol together.`
        });
    }

    function clanmateFollowUps(player, clanmate) {
        const state = game.getState();
        const recent = (player.memories ?? []).filter(memory => memory.participants?.includes(clanmate.id));
        const patrol = recent.findLast(memory =>
            ["rival_patrol", "broken_ground_rescue"].includes(memory.event) && state.day - memory.day <= 5);
        const lastThanks = recent.findLast(memory => memory.event === "patrol_gratitude");
        const loss = (clanmate.memories ?? []).findLast(memory => memory.event === "clan_loss" &&
            !memory.privateOwnerId && memory.participants?.length);
        const lossId = loss?.participants[0];
        const close = game.relationship(player, clanmate) >= 25 || game.relationship(clanmate, player) >= 25 ||
            game.areCloseRelatives(player, clanmate);
        const grief = close && clanmate.griefUntilDay > state.day && loss &&
            !recent.some(memory => memory.event === "grief_check_in" && memory.departedId === lossId);
        const question = ClanQuirks.privateQuestion(player, clanmate);
        return [
            ...(patrol && (!lastThanks || (patrol.day > lastThanks.day && state.day - lastThanks.day >= 5))
                ? [{ id: "patrol", text: "Talk about the patrol", next: "patrol" }] : []),
            ...(grief ? [{ id: "grief", text: "Check in after the vigil", next: "grief", lossId }] : []),
            ...(question ? [{ ...question, next: "quirk" }] : [])
        ];
    }

    function resolveClanmateFollowUp(player, clanmate, followUp) {
        const state = game.getState();
        const { kind, action, lossId } = followUp;
        const trust = Relationships.trustToward(clanmate, player);
        const bond = game.relationship(clanmate, player);
        const guarded = hasPersonality(clanmate, "wary", "proud", "stubborn");
        let description;
        let welcomed;
        if (kind === "forgive") {
            if (!Relationships.grudgeWith(player, clanmate)) return "You have already let this go.";
            Relationships.clearEnmity(player, clanmate);
            const description = `${player.name} decided to let go of ${CatPronouns.get(player).possessive} grudge against ${clanmate.name}.`;
            game.rememberEvent(player, "forgave_grudge", {
                description, importance: 3, participants: [clanmate.id], privateOwnerId: player.id
            });
            return `You decide to let go of your grudge against ${clanmate.name}.`;
        }
        if (kind === "grievance") {
            const grievance = Relationships.grudgeWith(clanmate, player)?.grievances.find(entry =>
                entry.incidentId === followUp.incidentId && (!entry.privateOwnerId || entry.privateOwnerId === player.id));
            if (!grievance) return "There is nothing left to discuss.";
            const openness = bond + (trust - 50) / 2 - (guarded ? 10 : 0);
            if (action === "ask") {
                if (openness < 5) return '"I’d rather leave that alone for now."';
                const replies = {
                    patrol_credit: "I wanted the Clan to hear what I did on that patrol, too.",
                    unfair_accusation: "You blamed me for the hunt before I could tell you my side.",
                    public_insult: "It hurt to hear you say that where the whole Clan could hear.",
                    fresh_kill_dispute: "I didn’t think I got a fair chance to explain how the prey was shared."
                };
                return `"${replies[grievance.cause] ?? "I’m still thinking about what happened. I’d like us to talk it through someday."}"`;
            }
            const accepted = openness >= 5 + grievance.strength * 10;
            if (accepted) {
                Relationships.resolveGrievance(clanmate, player, grievance.incidentId);
                Relationships.adjustTrust(clanmate, player, 3);
            }
            const response = accepted ? "I appreciate you saying that. We can put it behind us." :
                "I heard you. I still need some time.";
            const memory = `${player.name} apologized to ${clanmate.name}. "${response}"`;
            for (const [cat, other] of [[player, clanmate], [clanmate, player]]) {
                game.rememberEvent(cat, "private_apology", {
                    description: memory, importance: 3, participants: [other.id], privateOwnerId: cat.id
                });
            }
            return `"${response}"`;
        } else if (kind === "patrol") {
            if (action === "ask") {
                return hasPersonality(clanmate, "ambitious", "proud")
                    ? '"I wanted the Clan to see what I could do. You gave me something to aim for."'
                    : '"I just wanted to see how I measured up. I didn’t mean for it to spoil the patrol."';
            }
            const publicCredit = action === "credit";
            welcomed = !Relationships.enmityWith(clanmate, player) && (bond >= -20 || trust >= 55);
            if (publicCredit) clanmate.respect = game.clamp((clanmate.respect ?? 50) + 2, 0, 100);
            if (welcomed) {
                Relationships.adjustTrust(clanmate, player, publicCredit ? 1 : 3);
                Relationships.adjustJealousyAdmiration(clanmate, player, 4);
            }
            const opening = publicCredit
                ? `${player.name} gave ${clanmate.name} credit in front of the Clan for ${CatPronouns.get(clanmate).possessive} work on patrol.`
                : `${player.name} thanked ${clanmate.name} for helping on patrol.`;
            description = `${opening} ${clanmate.name} ${welcomed ? "admitted they had worked well together." : "gave a curt nod and walked away."}`;
            if (publicCredit) {
                game.recordCatEvent("patrol_gratitude", [player, clanmate], {
                    description, importance: 3, logToChronicle: true
                });
            } else {
                for (const [speaker, listener] of [[player, clanmate], [clanmate, player]]) {
                    game.rememberEvent(speaker, "patrol_gratitude", {
                        description, importance: 3, participants: [listener.id], privateOwnerId: speaker.id
                    });
                }
            }
        } else if (kind === "grief") {
            const opening = {
                prey: `${player.name} brought ${clanmate.name} a piece of prey.`,
                sit: `${player.name} sat beside ${clanmate.name} after the vigil.`,
                remember: `${player.name} asked ${clanmate.name} what ${CatPronouns.get(clanmate).subject} missed most about the cat ${CatPronouns.get(clanmate).subject} lost.`
            }[action];
            if (action === "prey" && state.prey < 1) return "The prey pile is empty.";
            welcomed = bond + (trust - 50) / 2 >= (action === "remember" && guarded ? 35 : 10);
            if (welcomed) {
                if (action === "prey") {
                    state.prey--;
                    clanmate.hunger = game.clamp(clanmate.hunger - 20, 0, 100);
                }
                Relationships.adjustTrust(clanmate, player, action === "remember" ? 4 : 2);
            }
            const response = !welcomed ? "asked for a little time alone." : {
                prey: "pulled it closer and asked if they could share the meal.",
                sit: "shifted over to make room and stayed until the clearing emptied.",
                remember: "remembered how the two of them used to stay awake talking after everyone else had fallen asleep."
            }[action];
            description = `${opening} ${clanmate.name} ${response}`;
            game.recordCatEvent("grief_check_in", [player, clanmate], { description, importance: 3, departedId: lossId });
        } else {
            if (ClanQuirks.privateQuestion(player, clanmate)?.id !== action) return "There's nothing to ask about today.";
            description = ClanQuirks.resolve({ action }, { observer: player, owner: clanmate });
            welcomed = player.quirkKnowledge?.[clanmate.id]?.motiveKnown;
        }

        if (welcomed) {
            (state.clanmateCallbacks ??= []).push({
                kind, playerId: player.id, clanmateId: clanmate.id, dueDay: state.day + game.rand(2, 4)
            });
        }
        return description;
    }

    function advanceClanmateCallbacks() {
        const state = game.getState();
        if (!state.clanmateCallbacks?.length) return [];
        const notices = [];
        state.clanmateCallbacks = state.clanmateCallbacks.filter(callback => {
            const player = game.getCat(callback.playerId);
            const clanmate = game.getCat(callback.clanmateId);
            if (!player || !clanmate || state.day > callback.dueDay + 5) return false;
            if (state.day < callback.dueDay || player.quarantined || clanmate.quarantined) return true;

            const { kind } = callback;
            if (kind === "patrol" && Relationships.enmityWith(clanmate, player)) return false;
            const lines = {
                patrol: `${clanmate.name} caught ${player.name} hanging near the camp entrance and asked if they could go on another patrol together.`,
                grief: `${clanmate.name} remembered how ${player.name} had checked on ${CatPronouns.get(clanmate).object} after the vigil and came over to ask how ${player.name}'s day was going.`,
                quirk: `${clanmate.name} quietly thanked ${player.name} for hearing ${CatPronouns.get(clanmate).object} out. "Honestly, I wasn't sure what you'd think of me if I told you so I'm glad you asked."`
            };
            const description = lines[kind];
            if (!description) return false;
            Relationships.adjustTrust(player, clanmate, 2);
            game.recordConversationContact([player, clanmate]);
            if (kind === "quirk") {
                game.rememberEvent(player, "clanmate_follow_up", {
                    description, importance: 3, participants: [clanmate.id], privateOwnerId: player.id
                });
            } else {
                game.recordCatEvent("clanmate_follow_up", [player, clanmate], {
                    description, importance: 3, logToChronicle: true
                });
            }
            if (state.playerCatId === player.id) notices.push(description);
            return false;
        });
        return notices;
    }

    function kitConversation(player, clanmate, cautious) {
        const playerIsKit = player.age < 6;
        const clanmateIsKit = clanmate.age < 6;
        if (!playerIsKit && !clanmateIsKit) return null;

        const parent = clanmateIsKit ? clanmate.parents?.includes(player.id) : player.parents?.includes(clanmate.id);
        const sibling = player.parents?.some(id => clanmate.parents?.includes(id));
        let greeting, prompt, choices;
        if (clanmateIsKit) {
            const greetings = parent
                ? ["{player}! Look what I found by the nursery. Pretty cool, huh?", "Will you sleep in my nest with me tonight?"]
                : sibling ? ["{player}! Race you to the nursery entrance!", "I saved you the good spot in the nest."]
                    : playerIsKit ? ["Want to play by the nursery?", "Come over here, {player}. I found a shiny rock that you might like."]
                        : ["Hi, {player}. Did you just come from the forest? You smell funny!", "Wait! Can you stay for a little bit? I’ve got something I just got to show you."];
            greeting = cautious ? "Oh. Um. Yeah, you can sit here, just don't touch my moss ball." : pickClanmateLine(greetings);
            prompt = "What do you want to talk about?";
            const nurseryStories = {
                ambitious: "I told the apprentices to invite me out on a patrol, but they said I had to wait until I was six moons. Ugh!",
                bold: "I can jump straight over that log. Wanna see?",
                curious: "Look! There's a bug over here! Do you think it has a mom and dad too?",
                gentle: "I added more moss to the nests so nobody has to sleep on the pokey bits.",
                observant: "There's a bird that always lands in the tree across from the nursery. It must be brave, sitting so close to our camp every day!",
                playful: "I hid a burr in the moss ball. It kept sticking to my tail!"
            };
            choices = [
                {
                    text: "Ask about the nursery", spendTime: true, bond: 4, outcome: `"${nurseryStories[clanmate.personality] ??
                        pickClanmateLine(["We tried to make a den out of twigs yesterday, but it fell apart when we tried to go in.",
                            "I heard the apprentices laughing in their den last night. Do you think they get to stay up later than us? I hope not!!!", "It's booooring in here."])}"`
                },
                {
                    text: "Pretend to be Clan leader", spendTime: true, bond: 3,
                    outcome: `{player}'s first act as leader is to name {clanmate} as {player:possessive} deputy, much to {clanmate:possessive} delight. "Now that I'm deputy, I’m gonna send out a patrol to find the biggest mouse in the whole forest!" {clanmate} sits up as tall as {clanmate:subject} can as {clanmate:subject} speaks, puffing out {clanmate:possessive} chest.`
                },
                {
                    text: "Tell a nursery story", spendTime: true, bond: 3,
                    outcome: pickClanmateLine(['"Wait. What happened to the mouse?" {clanmate} edges closer.',
                        '"Tell me the part with the fox again." {clanmate} rests {clanmate:possessive} chin on a paw.'])
                }
            ];
        } else {
            const greetings = parent ? ["There you are. Come sit by me.", "I saved some room in the nest for you, {player}."]
                : sibling ? ["Hey, little tail. Want to hear what happened outside camp?", "I’ve got a minute if you want company."]
                    : clanmate.rank === "Elder" ? ["Come sit where I can hear you, little one.", "Pull up some moss, {player}."]
                        : ["Hello, {player}. How are things in the nursery?", "Mind the brambles on your way over, {player}."];
            greeting = cautious ? "All right, {player}. You can sit here for a bit." : pickClanmateLine(greetings);
            prompt = "What’s on your mind, {player}?";
            choices = [
                {
                    text: "Ask about life outside the nursery", spendTime: true, bond: 4,
                    outcome: clanmate.rank === "Apprentice" ? '"Mostly I’m learning which paws go where. My mentor makes it look easier than it is."' :
                        pickClanmateLine(['"Outside camp, you listen before you move. Even the birds can tell you when to stop."',
                            '"On my first patrol, I paid so much attention to the trees that I walked into a bush."'])
                },
                {
                    text: "Ask for a story", spendTime: true, bond: 3,
                    outcome: pickClanmateLine(['"I know one about a mouse that stole a warrior’s supper. Want to hear how it did it?"',
                        '"When I was little, I thought the stars came down to drink from the stream."'])
                },
                {
                    text: "Show them a nursery trick", spendTime: true, bond: 3,
                    outcome: parent ? '"There, I saw it this time! You’ve been practicing." {clanmate} smiles at {player}.' :
                        '"Do that again. I want to see where you put your paws." {clanmate} watches closely.'
                }
            ];
        }

        if (clanmateIsGrieving(clanmate, game.getState().day)) {
            greeting = clanmateIsKit ? "Can you sit with me? It’s too quiet here." : "I’m having a quiet day. You’re welcome to sit with me.";
            choices = [
                {
                    text: "Keep them company", spendTime: true, bond: 3, outcome: clanmateIsKit
                        ? '"Can you stay until I get sleepy?" {clanmate} makes a little room in the nest.'
                        : '"Thank you, {player}." {clanmate} rests quietly beside {player}.'
                },
                ...choices
            ];
        }
        return { greeting, prompt, choices };
    }

    function showClanmateConversation(player, clanmate, onChoice) {
        const tone = clanmateConversationTone(clanmate, player);
        const { greetings, stay, leave } = CLANMATE_CONVERSATIONS[tone];
        const greeting = pickClanmateLine(greetings);
        const cautious = ["enemies", "strained", "rivals"].includes(tone);
        const nursery = kitConversation(player, clanmate, cautious);
        const circumstance = clanmateCircumstance(clanmate, player, cautious);
        const secondaryLines = CLANMATE_CHAT_LINES[clanmate.secondaryPersonality];
        const opening = circumstance ? pickClanmateLine(circumstance) :
            CLANMATE_PERSONALITY_LINES[clanmate.personality]?.[Number(cautious)];
        const conversationTopic = circumstance?.find(line => line !== opening) ?? (cautious
            ? pickClanmateLine(["Nothing out of the ordinary. I’ve kept busy.", "I’d rather talk about something that happened today."])
            : pickClanmateLine((secondaryLines && Math.random() < .25 ? secondaryLines : CLANMATE_CHAT_LINES[clanmate.personality]) ??
                ["Camp was busy earlier. It’s quieter now.", "I had a little time to myself this morning."]));
        const reactions = CLANMATE_REACTIONS[tone] ?? (cautious ? CLANMATE_REACTIONS.guarded :
            ["family", "friends"].includes(tone) ? CLANMATE_REACTIONS.close : CLANMATE_REACTIONS.neutral);
        const joke = clanmateIsGrieving(clanmate, game.getState().day)
            ? "{clanmate} lets out a small breath of laughter, then settles back into the quiet."
            : pickClanmateLine(reactions.joke);
        const followUps = clanmateFollowUps(player, clanmate);
        const patrol = followUps.find(choice => choice.id === "patrol");
        const grief = followUps.find(choice => choice.id === "grief");
        const question = followUps.find(choice => choice.next === "quirk");
        const grievance = Relationships.grudgeWith(clanmate, player)?.grievances.findLast(entry =>
            !entry.privateOwnerId || entry.privateOwnerId === player.id);
        const canForgive = Boolean(Relationships.grudgeWith(player, clanmate));
        const canConfess = !nursery && Boolean(playerConfession(player, clanmate));
        const mentorship = game.mentorConversation(player, clanmate);
        const canRequestMentorReturn = game.nurseryMentorRequest(player, clanmate);
        const activityChoices = [
            ...(!mentorship && player.age >= 6 && clanmate.age >= 6 && player.energy >= 12 && clanmate.energy >= 8
                ? [{ text: "Practice hunting together", activity: "practice" }] : []),
            ...(game.getState().prey > 0 && Math.max(player.hunger, clanmate.hunger) >= 20
                ? [{ text: "Share a piece of prey", activity: "prey" }] : []),
            ...(Math.min(player.age, clanmate.age) < 6 && player.energy >= 4 && clanmate.energy >= 4
                ? [{ text: "Play with a moss ball", activity: "play" }] : [])
        ].map(choice => ({ ...choice, outcome: `"${clanmateActivityLine(choice.activity, tone, clanmate, cautious)}"` }));
        const topic = (text, choices, backTo = "start") => ({
            speaker: "clanmate", decisionMaker: "player", text, choices: [...choices, { text: "Back", next: backTo }]
        });
        showStoryEvent({
            title: "Time with a Clanmate",
            outcomeSpeaker: "clanmate",
            dialogue: {
                start: {
                    speaker: "clanmate",
                    decisionMaker: "player",
                    text: '"' + (nursery?.greeting ?? [greeting, opening].filter(Boolean).join(" ")) + '"',
                    choices: [
                        ...(canRequestMentorReturn ? [{
                            text: player.rank === "Apprentice" ? "Ask to train with your old mentor" : "Ask your apprentice to return",
                            nurseryMentorReturn: true
                        }] : []),
                        ...(mentorship?.playerIsApprentice ? [{
                            text: "Ask your mentor to train", mentorship: { action: "ask" }
                        }] : mentorship && (mentorship.skills.length || mentorship.tasks.length) ? [{
                            text: "Mentor your apprentice", next: "mentor"
                        }] : []),
                        { text: "Chat", next: "chat" },
                        ...(activityChoices.length ? [{ text: "Do something together", next: "activities" }] : []),
                        ...(followUps.length === 1 ? followUps :
                            followUps.length ? [{ text: "Follow up", next: "followUps" }] : []),
                        ...(grievance || canForgive || canConfess ? [{ text: "Talk privately", next: "privateTalk" }] : []),
                        { text: "Maybe later", outcome: leave, cancelled: true }
                    ]
                },
                chat: topic(`"${nursery?.prompt ?? "What did you want to talk about?"}"`, nursery?.choices ?? [
                    { text: "Ask about their day", outcome: `"${conversationTopic}" ${stay}`, spendTime: true, bond: 4 },
                    { text: "Share a joke", outcome: joke, spendTime: true, bond: cautious ? 1 : 3 },
                    {
                        text: "Listen for a while", outcome: `"${conversationTopic}" ${pickClanmateLine(reactions.listen)}`,
                        spendTime: true, bond: 3
                    }
                ]),
                activities: topic('"What did you have in mind?"', activityChoices),
                ...(mentorship && !mentorship.playerIsApprentice && {
                    mentor: topic('"{player}, what should I work on today?"', [
                        ...(mentorship.skills.length ? [{ text: "Train together", next: "mentorLesson" }] : []),
                        ...(mentorship.tasks.length ? [{ text: "Give a task at camp", next: "mentorTask" }] : [])
                    ]),
                    mentorLesson: topic('"Which skill are we practicing?"', mentorship.skills.map(skill => ({
                        text: `Practice ${skill}`, mentorship: { action: "train", skill }
                    })), "mentor"),
                    mentorTask: topic('"What needs doing in camp?"', mentorship.tasks.map(({ id, label }) => ({
                        text: label, mentorship: { action: "task", task: id }
                    })), "mentor")
                }),
                followUps: topic('{clanmate} turns to listen.', followUps),
                privateTalk: topic('{clanmate} steps aside so the others can’t hear.', [
                    ...(grievance ? [
                        { text: "Ask what upset them", followUp: { kind: "grievance", action: "ask", incidentId: grievance.incidentId } },
                        { text: "Apologize for what happened", followUp: { kind: "grievance", action: "apologize", incidentId: grievance.incidentId } }
                    ] : []),
                    ...(canForgive ? [{ text: "Let go of your grudge", followUp: { kind: "forgive" } }] : []),
                    ...(canConfess ? [{ text: "Talk about your feelings", talkAboutFeelings: true }] : [])
                ]),
                ...(patrol && {
                    patrol: topic("{clanmate} pauses when you bring up the patrol.", [
                        { text: "Thank {clanmate:object} privately", followUp: { kind: "patrol", action: "thank" } },
                        { text: "Give {clanmate:object} credit in front of the Clan", followUp: { kind: "patrol", action: "credit" } },
                        ...(Relationships.rivalriesWith(clanmate, player).length || Relationships.rivalriesWith(player, clanmate).length
                            ? [{ text: "Ask about the competition", followUp: { kind: "patrol", action: "ask" } }] : [])
                    ])
                }),
                ...(grief && {
                    grief: topic("{clanmate} sits at a distance from the rest of the Clan.", [
                        ...(game.getState().prey > 0 ? [{ text: "Bring {clanmate:object} prey", action: "prey" }] : []),
                        { text: "Sit beside {clanmate:object}", action: "sit" },
                        { text: "Ask about a favorite memory", action: "remember" }
                    ].map(({ text, action }) => ({ text, followUp: { kind: "grief", action, lossId: grief.lossId } })))
                }),
                ...(question && {
                    quirk: topic("{clanmate} glances around. The two of you have a moment alone.", [
                        { text: question.text, followUp: { kind: "quirk", action: question.id } }
                    ])
                })
            }
        }, { player, clanmate }, onChoice);
    }

    function showClanmateReply(clanmate, text, onFinish) {
        const player = game.getCat(game.getState().playerCatId);
        showStoryEvent({
            title: "Time with a Clanmate",
            dialogue: { start: { speaker: "clanmate", text, continueText: "Finish" } }
        }, { clanmate, player }, onFinish);
    }

    function resolveChoiceParticipants(event, choice, participants) {
        if (event.id !== "jealous_words" || choice.id !== "talk_privately") {
            return { choice, participants };
        }

        const { jealous_cat, clanmate } = participants;
        const { relationship, relationshipLabel } = window.Relationships;
        const friends = [];
        const neutral = [];
        for (const cat of game.getState().cats) {
            if (!cat || cat.alive === false || cat.quarantined || cat.id === jealous_cat.id || cat.id === clanmate.id) continue;
            if (!canPairExperienceEvent(event, jealous_cat, cat)) continue;

            const label = relationshipLabel(relationship(jealous_cat, cat));
            if (label === "friendly" || label === "close bond") friends.push(cat);
            if (label === "neutral") neutral.push(cat);
        }

        const pool = friends.length ? friends : neutral;
        if (pool.length) {
            const confidant = pool[Math.floor(Math.random() * pool.length)];
            return { choice, participants: { jealous_cat, confidant } };
        }

        return {
            choice: {
                ...choice,
                outcome: "{jealous_cat} keeps {jealous_cat:possessive} thoughts to {jealous_cat:reflexive} for now.",
                effects: []
            },
            participants: { jealous_cat }
        };
    }

    function showStoryEvent(event, participants, onChoice) {
        const slot = game.eventSlot;
        if (!slot.hidden) return;

        const panel = document.createElement("div");
        panel.className = event.dialogue
            ? "story-event-panel story-dialogue"
            : "story-event-panel story-event";
        const previousFocus = document.activeElement;

        function clearEvent() {
            if (slot.hidden) return;
            slot.hidden = true;
            panel.remove();
            game.setEventActive(false);
            const focusTarget = previousFocus !== document.body && previousFocus?.getClientRects().length
                ? previousFocus
                : document.querySelector(".tabs .active");
            focusTarget?.focus();
        }

        function completeEvent(result, displayedText) {
            clearEvent();
            const resolved = resolveChoiceParticipants(event, result, participants);
            const { choice, participants: choiceParticipants } = resolved;
            recordEventParticipants(event, choiceParticipants);
            onChoice({
                ...choice,
                outcome: choice.outcome ? formatStoryLine(choice.outcome, choiceParticipants,
                    getParticipant(choiceParticipants, choice.speaker ?? event.outcomeSpeaker)) :
                    displayedText ?? formatStoryLine(choice, choiceParticipants)
            }, choiceParticipants);
            game.showPendingDayEvents();
        }

        function showPanel(text, speaker) {
            panel.replaceChildren();

            if (speaker && game?.renderPortrait) {
                const portrait = document.createElement("canvas");
                portrait.className = "story-dialogue-portrait";
                portrait.setAttribute("aria-hidden", "true");
                panel.appendChild(portrait);
                game.renderPortrait(portrait, speaker);
            }

            const card = document.createElement("div");
            card.className = "story-event-card";

            const nameplate = document.createElement("h2");
            nameplate.id = "storyEventSpeaker";
            nameplate.textContent = speaker?.name || event.title;
            nameplate.tabIndex = -1;
            nameplate.setAttribute("aria-describedby", "storyEventText");

            const description = document.createElement("p");
            description.id = "storyEventText";
            description.innerHTML = NarrativeText.toHtml(text);

            card.appendChild(nameplate);
            const cue = eventCue(participants, speaker);
            if (cue) {
                const communication = document.createElement("p");
                communication.id = "storyEventCommunication";
                communication.className = "muted";
                communication.textContent = cue;
                card.appendChild(communication);
                nameplate.setAttribute("aria-describedby", "storyEventCommunication storyEventText");
            }
            card.appendChild(description);
            panel.appendChild(card);

            const actions = document.createElement("div");
            actions.className = "story-event-actions";
            panel.appendChild(actions);
            return actions;
        }

        function addChoice(actions, label, onClick) {
            const button = document.createElement("button");
            button.type = "button";
            button.innerHTML = NarrativeText.toHtml(getDialogueText(label, participants));
            button.addEventListener("click", onClick);
            actions.appendChild(button);
        }

        function playerMakesDecision(role) {
            const cat = getParticipant(participants, role);
            return Boolean(cat && cat.id === game.getState().playerCatId);
        }

        function showNode(nodeId) {
            const node = event.dialogue[nodeId];

            if (!node) {
                console.error("Missing dialogue node:", nodeId);
                clearEvent();
                return;
            }

            const dialogueText = formatStoryLine(node, participants);
            const actions = showPanel(dialogueText, getParticipant(participants, node.speaker));
            const choices = availableChoices(node, participants);

            function advance(choice) {
                if (choice.next) {
                    event.onDialogueStep?.(choice.next);
                    showNode(choice.next);
                } else {
                    completeEvent(choice);
                }
            }

            function chooseNpcChoice() {
                if (node.conflict || node.clanConflict) return chooseNpcDialogueChoice({ ...node, choices }, participants);

                // The confessor decides whether to confess
                if (
                    event.participantType === "confession_pair" &&
                    nodeId === "start"
                ) {
                    return chooseNpcDialogueChoice({ ...node, choices }, participants);
                }

                // The recipient decides whether to accept or reject
                if (
                    (event.participantType === "confession_pair" && nodeId === "confession" ||
                        event.participantType === "known_admirer_pair" && nodeId === "start")
                ) {
                    return chooseNpcDialogueChoice({ ...node, choices }, participants);
                }
                // Otherwise, let the NPC randomly choose
                return choices[
                    Math.floor(Math.random() * choices.length)
                ];
            }

            if (!choices.length) {
                addChoice(actions, node.continueText ?? "Continue", () => completeEvent(node, dialogueText));
            } else if (playerMakesDecision(node.decisionMaker)) {
                choices.forEach(choice => {
                    addChoice(actions, choice.text, () => advance(choice));
                });
            } else {
                addChoice(actions, "Next", () => advance(chooseNpcChoice() || choices[0]));
            }

            if (!slot.hidden) {
                panel.querySelector("h2").focus();
            }
        }

        if (event.dialogue) {
            showNode(event.startNode ?? "start");
        } else {
            const speaker = getParticipant(participants, event.speaker);
            const actions = showPanel(formatStoryLine(event.description ?? "", participants, speaker), speaker);
            if (event.playerChoice || playerMakesDecision(event.decisionMaker)) {
                event.choices.forEach(choice => {
                    addChoice(actions, choice.text, () => completeEvent(choice));
                });
            } else {
                addChoice(actions, "Continue", () => {
                    const choice = event.choices.find(option => option.id === event.npcChoice) ??
                        event.choices[Math.floor(Math.random() * event.choices.length)];
                    completeEvent(choice);
                });
            }
        }

        if (panel.childElementCount) {
            slot.appendChild(panel);
            slot.hidden = false;
            game.setEventActive(true);
            panel.querySelector("h2").focus({ preventScroll: true });
            slot.scrollIntoView({ block: "nearest" });
        }
    }

    function runNpcDialogue(event, participants, onComplete) {
        if (!event.dialogue || !participants) return;

        const describedCues = new Set();
        let outcome = "";
        let previousSpeaker;
        let nodeId = "start";
        let attempts = 0;

        while (attempts < 20) {
            attempts++;

            const node = event.dialogue[nodeId];

            if (!node) {
                console.error("Missing NPC dialogue node:", nodeId);
                return;
            }

            const speaker = getParticipant(participants, node.speaker);
            const cue = event.private ? "" : eventCue(participants, speaker);
            const line = [];
            if (cue && !describedCues.has(cue)) {
                line.push(cue);
                describedCues.add(cue);
            }
            const text = formatStoryLine(node, participants, speaker);
            if (text) line.push(text);
            if (line.length) {
                const changedSpeaker = previousSpeaker && speaker && previousSpeaker !== speaker;
                if (outcome) outcome += event.paragraphsBySpeaker && changedSpeaker ? "\n\n" : " ";
                outcome += line.join(" ");
                previousSpeaker = speaker;
            }

            // We've reached the ending. Apply its effects and finish.
            const choices = availableChoices(node, participants);
            if (!choices.length) {
                recordEventParticipants(event, participants);

                onComplete({
                    ...node,
                    outcome
                });

                return;
            }

            // Choose the next dialogue branch.
            const choice = chooseNpcDialogueChoice({ ...node, choices }, participants);

            if (!choice) {
                console.error("NPC could not choose a dialogue option:", nodeId);
                return;
            }

            // Move to the next dialogue node.
            if (!choice.next) {
                recordEventParticipants(event, participants);

                onComplete({
                    ...choice,
                    outcome
                });

                return;
            }

            nodeId = choice.next;
        }

        console.error("NPC dialogue exceeded maximum steps.");
    }

    // Expose the event library without placing
    // variables in the global namespace
    return {
        initialize,
        offerRescuerAdoption,
        buildPatrolConflict,
        buildBrokenGround,
        resolveBrokenGround,
        findRescueThanks,
        resolveRescueThanks,
        readyAfterFall,
        rememberReturnPatrol,
        showRecoveredPatrolChoice,
        resolveFootprintsEncounter,
        events,
        getStoryHistory,
        formatText: getDialogueText,
        eventCue,
        shouldTriggerEvent,
        getRandomEvent,
        selectParticipants,
        resolveChoiceParticipants,
        involvesPlayer,
        showStoryEvent,
        showClanmateConversation,
        showClanmateReply,
        rememberRivalPatrol,
        resolveClanmateFollowUp,
        advanceClanmateCallbacks,
        findMutualConfession,
        playerConfession,
        findClanFight,
        buildClanFight,
        findDisciplineStory,
        findClanArgument,
        findFriendshipReassessment,
        findClanReconciliation,
        findMateConflict,
        findApprenticeStory,
        resolveApprenticeBond,
        runNpcDialogue,

        // Cooldown and history helpers
        getCurrentDay,
        canTriggerEvent,
        isEventOnCooldown,
        recordEvent,
        canPairExperienceEvent,
        areParticipantsEligible,
        recordEventParticipants,
        recordPairEvent,
        lastPairEventDay,
        isGivingSpace
    };

})();
