/* clan prototype
   One-file simulation engine: original lore, local-only save, simplified Mendelian genetics.
   This is a playable foundation, not a biologically complete feline genetics simulator. */
(async () => {
    "use strict";

    const SAVE_KEY = "winterclan-save-v1";
    const SAVE_VERSION = 7;
    const DAYS_PER_MOON = 30;
    const ELDER_MIN_AGE = 72;
    const CLAN_ENDING = "The camp has fallen silent. Reset the game to begin a new Clan.";
    const STARCLAN_LIMIT = 50;
    const GRIEF_DAYS = 5;
    let NAMES = {};

    function mateConcern(cat, mate) {
        const concerns = cat.relationships.mateConcerns ??= {};
        return concerns[mate.id] ??= { suspicion: 0, heard: {} };
    }

    // Load naming data from the JSON file.
    async function loadNameData() {
        try {
            const response = await fetch("data/names.json");

            if (!response.ok) {
                throw new Error("Could not load names.json");
            }

            NAMES = await response.json();

            console.log("Name data loaded!", NAMES);

        } catch (error) {
            console.error("Error loading name data:", error);
            throw error;
        }
    }

    // Initialize NPC behavior
    function initializeNpcAI() {
        if (!window.NPC) {
            console.error("npc-ai.js has not loaded correctly.");
            return false;
        }

        window.NPC.initialize({
            getState: () => state,
            livingCats,
            clamp,
            rand,
            pick,
            chance,
            setRelationship,
            relationship,
            canBecomeNaturalMates,
            recordCatEvent,
            canTrainNpcSkill,
            recordExamPractice,
            logEvent,
            showNotice,
            routineBondGain: window.Relationships.routineBondGain,
            tryDevelopCrush,
            refreshMutualCrush,
            updateBestFriendship,
            seasonName,
            advanceMoon,
            tryGenerateGossip,
            LOCATIONS
        });

        return true;
    }

    function initializeRelationships() {
        if (!window.Relationships) {
            console.error("relationships.js has not loaded correctly.");
            return false;
        }

        window.Relationships.initialize({
            clamp
        });

        return true;
    }

    // Initialize event module
    function initializeStoryEvents() {
        if (!window.StoryEvents) {
            console.error("story-events.js has not loaded correctly.");
            return false;
        }

        GrowingUp.initialize({
            getState: () => state, pick, chance, getCat, record: recordCatEvent, log: logEvent,
            contact: (cats, day) => CatConditions.recordContact(cats, "conversation", day)
        });
        window.StoryEvents.initialize({
            getState: () => state,
            daysPerMoon: DAYS_PER_MOON,
            canStartCrush,
            canBecomeMates,
            areCloseRelatives,
            relationship,
            mateConcern,
            getCat,
            chance,
            clamp,
            rand,
            logEvent,
            rememberEvent,
            recordCatEvent,
            recordConversationContact: cats => CatConditions.recordContact(cats, "conversation", state.day),
            tryDevelopCrush,
            resolveRescueDeaths,
            runPatrol,
            mentorConversation,
            nurseryMentorRequest,
            renderPortrait: renderCatPortrait,
            eventSlot: $("questCard"),
            showPendingDayEvents,
            setEventActive(active) {
                if (active) switchView("territory");

                document.querySelectorAll(".top-status, .tabs, #territoryGrid, #campRestBtn, #openMedicineDen, #medicineDen, .patrol-panel, .footer-actions")
                    .forEach(section => { section.inert = active; });
            }
        });

        return true;
    }

    // Initialize social reactions module
    function initializeSocialReactions() {
        if (!window.SocialReactions) {
            console.error("social-reactions.js has not loaded correctly.")
            return false;
        }

        window.SocialReactions.initialize({
            jealousyAdmiration,
            setJealousyAdmiration,
            adjustJealousyAdmiration,
            relationship,
            shareCrushOnSameCat,
            cats: () => livingCats()
        });

        livingCats().forEach(cat => {
            if (!cat.relationships) {
                cat.relationships = {};
            }

            if (
                !cat.relationships.jealousyAdmiration ||
                typeof cat.relationships.jealousyAdmiration !== "object"
            ) {
                cat.relationships.jealousyAdmiration = {};
            }
        });

        return true;
    }

    // Initialize gossip module 
    function initializeGossip() {
        if (!window.Gossip) {
            console.error("gossip.js has not loaded correctly.");
            return false;
        }

        window.Gossip.initialize({
            livingCats,
            pick,
            chance,
            shareCrushOnSameCat
        });

        return true;
    }

    // Memories
    function rememberEvent(cat, event, details = {}) {
        if (!cat) return;

        if (!Array.isArray(cat.memories)) {
            cat.memories = [];
        }

        const importance = details.importance ?? 1;

        cat.memories.push({
            day: state?.day ?? 1,
            event,
            importance,
            emotionalIntensity: importance * 25,
            ...details
        });

        // Keep up to 100 memories, removing the oldest
        // non-life-changing memory first when necessary.
        while (cat.memories.length > 100) {
            const removableIndex = cat.memories.findIndex(
                memory => (memory.importance ?? 1) < 4
            );

            if (removableIndex === -1) break;

            cat.memories.splice(removableIndex, 1);
        }
    }

    // Memory helper 
    function updateMemoryFeelings() {
        if (!state || !Array.isArray(state.cats)) return;

        for (const cat of state.cats) {
            if (!Array.isArray(cat.memories)) continue;

            for (const memory of cat.memories) {
                const importance = memory.importance ?? 1;

                // Initialize tracking for older memories.
                if (memory.emotionalIntensity === undefined) {
                    memory.emotionalIntensity = importance * 25;
                }

                if (memory.lastUpdatedDay === undefined) {
                    memory.lastUpdatedDay = memory.day ?? state.day ?? 1;
                }

                const currentDay = state.day ?? 1;
                const elapsedDays = Math.max(
                    0,
                    currentDay - memory.lastUpdatedDay
                );

                if (elapsedDays === 0) continue;

                let fadeRate = 0.15 / importance;

                // Personality affects how quickly feelings fade.
                if (cat.personality === "loyal") {
                    fadeRate *= 0.75;
                }

                if (cat.personality === "observant") {
                    fadeRate *= 0.80;
                }

                if (cat.personality === "playful") {
                    fadeRate *= 1.30;
                }

                if (cat.personality === "bold") {
                    fadeRate *= 1.20;
                }

                if (
                    cat.personality === "wary" &&
                    /rejection|embarrassment/i.test(memory.event)
                ) {
                    fadeRate *= 0.65;
                }

                memory.emotionalIntensity = Math.max(
                    0,
                    memory.emotionalIntensity - elapsedDays * fadeRate
                );

                memory.lastUpdatedDay = currentDay;
            }
        }
    }


    // Record events for involved cats
    function recordCatEvent(event, participants, details = {}) {
        const cats = participants.filter(Boolean);
        if (cats.length === 0) return;

        if (event === "friendly_interaction" || event === "disagreement") {
            CatConditions.recordContact(cats, "conversation", state.day);
        } else if (event === "family_time") {
            CatConditions.recordContact(cats, "close", state.day);
        }

        const eventId = `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const day = state?.day ?? 1;

        for (const cat of cats) {
            const others = cats.filter(other => other.id !== cat.id);

            rememberEvent(cat, event, {
                ...details,
                eventId,
                participants: others.map(other => other.id),
                day
            });
        }

        // Participants react emotionally to their shared interactions
        if ((event === "friendly_interaction" || event === "disagreement") &&
            window.SocialReactions?.reactToInteraction) {
            cats.forEach(cat => {
                cats
                    .filter(other => other.id !== cat.id)
                    .forEach(other => {
                        window.SocialReactions.reactToInteraction(cat, other, event);
                    });
            });
        }

        // Only add a clan log entry when explicitly requested.
        if (details.logToChronicle === true && typeof logEvent === "function") {
            const names = cats.map(cat => cat.name).join(" and ");
            const description = details.description || `${names}: ${event.replaceAll("_", " ")}.`;

            logEvent(event, description);
        }
    }

    // Apply relationship and memory consequences from story choices
    function applyStoryChoice(choice, participants) {
        if (!choice || !participants) return;

        const participantList = Array.isArray(participants)
            ? participants
            : Object.values(participants);

        const cats = participantList.filter(
            cat => cat && cat.alive !== false
        );

        if (cats.length === 0) return;

        const injuryMessages = [];
        const sceneInjuries = new Map();
        for (const effect of choice.effects || []) {

            if (effect.type === "weather_choice") {
                return resolveWeatherChoice(effect, participants);
            }
            if (effect.type === "clan_fight") {
                return resolveClanFight(participants.instigator, participants.other, effect);
            }
            if (effect.type === "discipline_argument") {
                recordCampMisconduct(participants[effect.accused], "argument", participants[effect.victim]);
            }
            if (effect.type === "discipline_misconduct") {
                const { actor, witness, other } = participants;
                if (ClanDiscipline.supervisedKit(actor, state.day)) {
                    return `An adult kept ${actor.name} close by, and the opportunity passed.`;
                }
                if (effect.kind === "roughness") return resolveClanFight(actor, other, {
                    publicOpening: StoryEvents.formatText(choice.outcome, participants), kitRoughness: true
                });
                ClanDiscipline.record(state, actor, { kind: effect.kind, witnesses: [witness], evidence: "witnessed",
                    victim: effect.outsiderId ? { id: effect.outsiderId } : undefined });
            }
            if (effect.type === "discipline_permission") {
                const { actor } = participants;
                const leader = currentLeader();
                if (!canLeadMeeting(leader)) return `${actor.name} decided to wait until the leader could hear the request.`;
                if (leader !== actor && Relationships.trustToward(leader, actor) < 40) {
                    return `${leader.name} refused permission. ${actor.name} stayed in camp.`;
                }
                const approvals = actor.approvedOutsiderContacts ??= [];
                if (!approvals.includes(effect.outsiderId)) approvals.push(effect.outsiderId);
                return `${leader.name} approved an open meeting at the border.`;
            }
            if (effect.type === "broken_ground_rescue") {
                return StoryEvents.resolveBrokenGround(effect, participants);
            }
            if (effect.type === "broken_ground_thanks") {
                return StoryEvents.resolveRescueThanks(effect, participants);
            }
            if (effect.type === "hidden_quirk") {
                return ClanQuirks.resolve(effect, participants);
            }
            if (effect.type === "apprentice_bond") {
                return StoryEvents.resolveApprenticeBond(effect, participants);
            }
            if (effect.type === "growing_up") {
                return GrowingUp.resolve(effect, participants);
            }
            if (effect.type === "growing_up_conflict") {
                return GrowingUp.resolveConflict(effect, participants);
            }

            if (effect.type === "footprints_encounter") {
                const delay = effect.warned ? rand(0, 3) : 0;
                if (delay > 0) {
                    state.pendingFootprints.push({
                        day: state.day + delay,
                        catIds: cats.map(cat => cat.id)
                    });
                    const wait = delay === 1 ? "tomorrow" : `in ${delay} days`;
                    return `The patrol sniffs around a bit, then decides it would be best to return to camp and warn the Clan about the mysterious pawprints. They will investigate the area again in ${wait}.`;
                }

                return resolveStoryFootprints(cats, effect.warned);
            }

            if (effect.type === "injury") {
                const cat = cats.find(participant => participant.id === effect.catId);
                if (cat && chance(effect.chance)) {
                    const added = CatConditions.add(cat, effect.condition, state.day, (type, message) => {
                        logEvent(type, message);
                        injuryMessages.push(message);
                    });
                    if (added) {
                        const injuries = sceneInjuries.get(cat.id) ?? [];
                        injuries.push(cat.conditions.at(-1));
                        sceneInjuries.set(cat.id, injuries);
                    }
                }
            }

            if (effect.type === "health") {
                const cat = cats.find(participant => participant.id === effect.catId);
                if (cat) {
                    cat.health = clamp(cat.health + effect.value, 0, 100);
                    if (cat.health === 0) {
                        const result = recordDeath(cat, `${cat.name} died from ${CatPronouns.get(cat).possessive} injuries.`,
                            sceneInjuries.get(cat.id), cats);
                        injuryMessages.push(result.message);
                    }
                }
            }

            if (effect.type === "predator_risk") {
                state.predatorRisk = {
                    bonus: effect.bonus,
                    expiresDay: state.day + effect.days
                };
            }

            if (effect.type === "exile_encounter") {
                const exile = state.exiledCats.find(entry => entry.cat.id === effect.catId);
                if (exile && exile.lastEncounterDay !== state.day) {
                    exile.lastEncounterDay = state.day;
                    exile.lastEncounterRole = effect.role;
                    recordCatEvent("exile_encounter", [...cats, exile.cat], {
                        importance: 3, description: choice.outcome
                    });
                }
            }

            // Relationship changes
            if (effect.type === "relationship") {
                const change =
                    effect.value === "positive" ? 5 :
                        effect.value === "negative" ? -5 :
                            typeof effect.value === "number" ? effect.value : 0;

                if (change === 0) continue;

                for (let i = 0; i < cats.length; i++) {
                    for (let j = i + 1; j < cats.length; j++) {
                        const a = cats[i];
                        const b = cats[j];

                        setRelationship(
                            a,
                            b,
                            relationship(a, b) + change
                        );
                    }
                }
            }

            // Memory recording
            if (effect.type === "argument_standing") {
                const { instigator, other } = participants;
                Relationships.setRelationship(instigator, other, relationship(instigator, other) + effect.bond,
                    relationship(other, instigator) + effect.bond);
                if (effect.bond > 0) {
                    StoryEvents.recordPairEvent("argument_defused", instigator, other);
                }
                const trust = effect.bond < -2 ? -5 : effect.bond > 0 ? 1 : 0;
                if (trust) {
                    Relationships.adjustTrust(instigator, other, trust);
                    Relationships.adjustTrust(other, instigator, trust);
                }
            }
            if (effect.type === "friendship_reassessment") {
                const { friend, other } = participants;
                const space = effect.outcome === "space";
                const bond = space ? -5 : 7;
                Relationships.setRelationship(friend, other, relationship(friend, other) + bond, relationship(other, friend) + bond);
                Relationships.adjustTrust(friend, other, space ? -2 : 6);
                Relationships.adjustTrust(other, friend, space ? -4 : 6);
                if (!space) {
                    for (const id of effect.argumentIds) {
                        Relationships.resolveGrievance(friend, other, id);
                        Relationships.resolveGrievance(other, friend, id);
                    }
                }
                if (effect.outcome === "stepBack") {
                    Relationships.setCompetitionAside(friend, other);
                    Relationships.setCompetitionAside(other, friend);
                }
            }
            if (effect.type === "argument_grievance") {
                Relationships.recordGrievance(participants[effect.from], participants[effect.to],
                    "public_insult", effect.incidentId, state.day);
                recordCampMisconduct(participants[effect.to], "argument", participants[effect.from], effect.incidentId);
            }
            if (effect.type === "argument_truce") {
                const { peacemaker, clanmate } = participants;
                Relationships.resolveGrievance(peacemaker, clanmate, effect.incidentId);
                Relationships.resolveGrievance(clanmate, peacemaker, effect.incidentId);
            }

            if (effect.type === "memory") {
                recordCatEvent(
                    effect.value || choice.id,
                    cats,
                    {
                        importance: effect.importance ?? 2,
                        ...(effect.bestFriendsAtStart ? { bestFriendsAtStart: true } : {}),
                        description: StoryEvents.formatText(
                            effect.description || choice.outcome || choice.text || "", participants
                        )
                    }
                );
            }

            // Add a rescued kitten to the clan
            if (
                effect.type === "special_event" &&
                effect.value === "rescue_kit"
            ) {
                const rescuedKit = makeCat({
                    age: rand(0, 5),
                    rank: "Kit",
                    notes: [
                        "Found alone in the bracken and taken in by the Clan."
                    ]
                });

                state.cats.push(rescuedKit);

                const rescuer = participants.patrol ?? cats[0];
                rescuedKit.rescuerId = rescuer.id;
                rememberEvent(rescuedKit, "taken_in_by_clan", {
                    description: `${rescuer.name} found ${CatPronouns.get(rescuedKit).object} crying alone in the bracken and brought ${CatPronouns.get(rescuedKit).object} into ${state.clanName}.`,
                    importance: 5,
                    participants: [rescuer.id]
                });
                if (choice.id === "adopt_rescued_kit" && ClanAdoptions.canParent(rescuer)) {
                    adoptKit(rescuedKit, [rescuer]);
                }

                console.log("Rescued kitten added to the Clan:", rescuedKit);
            }

            // Add a crush
            if (effect.type === "add_crush") {
                const confessor = participants[effect.from] || cats.find(
                    cat => cat.id === effect.from
                ) || cats[0];

                const target = participants[effect.to] || cats.find(
                    cat => cat.id === effect.to
                ) || cats[1];

                if (confessor && target) {
                    addCrush(confessor, target);
                }
            }

            if (effect.type === "clear_crush") {
                const admirer = participants[effect.from];
                const target = participants[effect.to];
                if (admirer && target) {
                    clearCrush(admirer, target);
                }
            }

            if (effect.type === "refresh_crush") {
                const admirer = participants[effect.from];
                const target = participants[effect.to];
                if (admirer && target) refreshCrush(admirer, target);
            }

            if (effect.type === "secret_relationship") {
                const { admirer, interest } = participants;
                if (admirer?.alive && interest?.alive &&
                    !areCloseRelatives(admirer, interest) &&
                    admirer.relationships.crushes.includes(interest.id) &&
                    interest.relationships.crushes.includes(admirer.id)) {
                    (admirer.relationships.secretPartners ??= {})[interest.id] = state.day;
                    (interest.relationships.secretPartners ??= {})[admirer.id] = state.day;
                }
            }

            if (effect.type === "resolve_mate_conflict") {
                const { challenger, partner } = participants;
                if (!challenger.relationships.mates.includes(partner.id) ||
                    !partner.relationships.mates.includes(challenger.id)) continue;

                const concern = mateConcern(challenger, partner);
                concern.pending = null;
                Relationships.adjustTrust(challenger, partner, effect.trust);
                concern.suspicion = effect.suspicion;
                setRelationship(challenger, partner, relationship(challenger, partner) + effect.bond);

                if (effect.separate) {
                    endMateTie(challenger, partner.id, "breakup");
                    endMateTie(partner, challenger.id, "breakup");
                } else if (effect.endOutsideTie) {
                    clearOutsideTie(partner, effect.interestId);
                }

                recordCatEvent(effect.separate ? "mates_separated" : "mates_reconciled", [challenger, partner], {
                    importance: effect.separate ? 5 : 4,
                    description: window.StoryEvents.formatText(choice.text, participants)
                });
            }

            // Become mates
            if (effect.type === "become_mates") {
                const first = participants[effect.from];
                const second = participants[effect.to];

                if (!first || !second) {
                    console.warn("Could not find cats for become_mates effect:", effect);
                    continue;
                }
                if (!canBecomeMates(first, second)) continue;

                // Add each cat to the other's mates list.
                if (!first.relationships.mates.includes(second.id)) {
                    first.relationships.mates.push(second.id);
                }

                if (!second.relationships.mates.includes(first.id)) {
                    second.relationships.mates.push(first.id);
                }

                // Clear their crushes on each other.
                clearOutsideTie(first, second.id);
                clearCrush(second, first);

                recordCatEvent("became_mates", [first, second], {
                    importance: 5,
                    description: `${first.name} and ${second.name} became mates after confessing their feelings.`
                });

                console.log(`${first.name} and ${second.name} are now mates!`);
            }
        }

        resolveLeadershipVacancy();
        if (injuryMessages.length) {
            return [choice.outcome || choice.text, ...injuryMessages].filter(Boolean).join(" ");
        }
    }


    function campWitnesses(...participants) {
        return livingCats().filter(cat => !participants.includes(cat) && cat.rank !== "Kit" && cat.age >= 6 && cat.health > 20 &&
            !cat.quarantined && cat.rank !== "Prisoner");
    }

    function recordCampMisconduct(cat, kind, victim, source) {
        const witnesses = campWitnesses(cat, victim).slice(0, 3);
        return ClanDiscipline.record(state, cat, { kind, victim, witnesses, source,
            evidence: witnesses.length || victim ? "witnessed" : "reported" });
    }

    function resolveClanFight(instigator, other, { publicOpening, privateReason, response, kitRoughness = false }) {
        if (!instigator?.alive || !other?.alive || instigator === other) return;
        if ([instigator, other].some(cat => cat.rank === "Prisoner") || ClanDiscipline.separated(state, instigator, other)) {
            return `${instigator.name} and ${other.name} were kept apart before the quarrel could turn physical.`;
        }
        const fighters = [instigator, other];
        const camp = campWitnesses(...fighters);
        const intervener = camp.find(cat => cat.rank === "Leader") ?? camp[0];
        const stepsIn = intervener && (response === "help" || (!response && chance(.5)));
        const fightersAtRisk = response || kitRoughness ? [other] : fighters;
        const fatal = !stepsIn && !response && chance(kitRoughness ? .002 : .01);
        const deceased = fatal ? pick(fightersAtRisk) : null;
        const severe = !stepsIn && response !== "retreat" && chance(kitRoughness ? .04 : .07);
        const injured = (severe || chance(response === "retreat" || stepsIn ? .10 : .30)) &&
            pick(fightersAtRisk.filter(cat => cat !== deceased));
        const lines = publicOpening ? [publicOpening] : [];

        CatConditions.recordContact(fighters, "close", state.day);
        if (stepsIn) {
            lines.push(`${intervener.name} stepped between ${instigator.name} and ${other.name}.`);
        } else if (response) {
            lines.push(`${other.name} managed to get clear without fighting back.`);
        } else {
            lines.push(`${instigator.name} and ${other.name} broke apart on their own.`);
        }
        if (injured) {
            injured.health = Math.max(1, injured.health - (severe ? 18 : 8));
            const recorded = CatConditions.add(injured, severe ? "brokenLeg" : "scrape", state.day, logEvent);
            lines.push(recorded ? `${injured.name} came away with ${severe ? "a broken leg" : "a scrape"}.` :
                `${injured.name} hurt ${CatPronouns.get(injured).possessive} ${severe ? "already broken leg" : "existing scrape"} in the fight.`);
        }
        const death = deceased && recordDeath(deceased, `${deceased.name} suffered a mortal injury during the fight.`,
            undefined, [...fighters, ...camp.slice(0, 3)]);
        if (death) lines.push(death.message);
        const causedDeath = deceased === other && !other.alive;
        const serious = causedDeath || deceased === other || (severe && injured === other);
        const witnesses = [...new Set([...(stepsIn ? [intervener] : []), ...camp.slice(0, serious ? 5 : 3)])];
        const incident = ClanDiscipline.record(state, instigator, {
            kind: causedDeath ? "killing" : serious ? "severeHarm" : "fight", victim: other, witnesses,
            evidence: other.alive || witnesses.length ? "witnessed" : "reported", intent: serious ? "reckless" : "deliberate"
        });
        if (incident) {
            const loss = serious ? 18 : injured === other ? 10 : 6;
            if (other.alive) {
                Relationships.adjustTrust(other, instigator, -loss);
                Relationships.setRelationship(other, instigator, relationship(other, instigator) - loss, relationship(instigator, other));
            }
            for (const cat of [...witnesses, ...(other.alive ? [other] : [])]) {
                Leadership.adjustRespect(cat, instigator, -loss);
                if (instigator.rank === "Leader" && cat !== other) Relationships.adjustTrust(cat, instigator, -loss);
            }
            if (instigator.rank === "Leader") Leadership.changeUnrest(state, serious ? 14 : 7);
        }
        const outcome = lines.join(" ");
        recordCatEvent("clan_fight", fighters, {
            description: outcome, importance: deceased ? 5 : 3, fightOpeningRecorded: !!publicOpening, privateFightReason: privateReason
        });
        Relationships.recordFightStarted(instigator, other);
        Relationships.recordFightGrudges(instigator, other, state.day);
        if (deceased && !deceased.alive) {
            resolveLeadershipVacancy();
            if (state.playerCatId === deceased.id) state.playerCatId = livingCats()[0]?.id ?? null;
            if (selectedCatId === deceased.id) selectedCatId = state.playerCatId;
        }
        return outcome;
    }

    const SEASONS = ["Newleaf", "Greenleaf", "Leaf-fall", "Leaf-bare"];
    const RANKS = ["Leader", "Deputy", "Medicine Cat", "Warrior", "Queen", "Apprentice", "Kit", "Elder"];
    const MEDICINE_APPRENTICE_RANK = "Medicine Cat Apprentice";
    const MEDICINE_APPRENTICE_LIMIT = 2;

    function rankLabel(cat) {
        return cat.rank === "Apprentice" && cat.medicineTrack ? MEDICINE_APPRENTICE_RANK : cat.rank;
    }

    const LOCATIONS = [
        { id: "pinewood", name: "Pinewood Trail", emoji: "↟𖠰˚☀︎↟𖠰", desc: "A familiar path with plenty of cover and small prey.", difficulty: "Easy", risk: 1, prey: [2, 5] },
        { id: "river", name: "Glassriver Bend", emoji: "°‧ 𓆝 𓆟 𓆞 ·｡", desc: "A quick river runs between smooth stones. Fish are plentiful, but the current is tricky.", difficulty: "Moderate", risk: 2, prey: [3, 6] },
        { id: "ridge", name: "Windcut Ridge", emoji: "ᨒ↟𖠰", desc: "An exposed ridge where sharp eyes and steady paws matter.", difficulty: "Hard", risk: 3, prey: [1, 4] },
        { id: "ruins", name: "Old Twoleg Ruins", emoji: "🏘", desc: "Strange scents, hidden spaces, and the occasional useful discovery.", difficulty: "Moderate", risk: 2, prey: [0, 2] },
        { id: "moonpool", name: "Moonpool Hollow", emoji: "꒷꒦︶꒷꒦︶ ๋ ࣭ ⭑꒷꒦", desc: "A quiet hollow where the clan leaves offerings and listens to old stories.", difficulty: "Story", risk: 1, prey: [0, 0] },
        { id: "bramble", name: "Bramble Maze", emoji: "⸙. ݁₊ ⸙͎. ݁˖ 𓃦. ݁𓍊. ݁ ݁𓃴", desc: "Dense thorn tunnels make this a good test of patience and agility.", difficulty: "Hard", risk: 3, prey: [1, 4] }
    ];

    const PERSONALITIES = [
        "bold",
        "gentle",
        "curious",
        "patient",
        "helpful",
        "wary",
        "playful",
        "proud",
        "observant",
        "stubborn",
        "loyal",
        "ambitious"
    ];

    const COLORS = {
        black: { label: "black", hex: "#4a4b4a" },
        chocolate: { label: "chocolate", hex: "#775747" },
        blue: { label: "blue-gray", hex: "#8a9698" },
        lilac: { label: "lilac-gray", hex: "#b2a4a8" },
        red: { label: "red", hex: "#c7804b" },
        cream: { label: "cream", hex: "#e8d5a7" },
        white: { label: "white", hex: "#eeeade" }
    };

    const $ = (id) => document.getElementById(id);
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
    const chance = (p) => Math.random() < p;
    const FAMILY_RULES = {
        gestationDays: 2 * DAYS_PER_MOON,
        stillbirthSeasonRisk: { Newleaf: .01, Greenleaf: 0, "Leaf-fall": .03, "Leaf-bare": .10 },
        litterCooldown: 180,
        attemptCooldown: 7,
        minimumHealth: 60,
        dailyNpcChance: 0.02,
        dailyParentChance: 0.15
    };
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

    function adjustFaith(cat, amount) {
        cat.faith = clamp((cat.faith ?? 50) + amount, 0, 100);
    }

    const { escapeHtml } = NarrativeText;

    let state;
    let selectedCatId = null;
    let profileView = {};
    let clanProfileOpen = false;
    let rosterPortraitObserver;
    let selectedView = "camp";
    let noticeTimer;

    function ageLabel(months) {
        if (months < 6) return `${months} moon${months === 1 ? "" : "s"} old`;
        if (months < 12) return `${months} moons old`;

        const years = Math.floor(months / 12);
        const rest = months % 12;

        return `${years} year${years === 1 ? "" : "s"}${rest ? `, ${rest} moon${rest === 1 ? "" : "s"}` : ""}`;
    }

    function randomGenes() {
        const choosePair = (dominant, recessive, carrierChance = .35) => {
            const roll = Math.random();

            if (roll < .35) return [dominant, dominant];
            if (roll < .35 + carrierChance) return [dominant, recessive];

            return [recessive, recessive];
        };

        return {
            // B = black-based, b = chocolate-based
            B: choosePair("B", "b", .4),

            // D = dense pigment, d/d produces a diluted color
            D: choosePair("D", "d", .35),

            // L = short fur, l/l = long fur
            L: choosePair("L", "l", .35),

            // S = white spotting tendency
            S: choosePair("S", "s", .45),

            // A = tabby/agouti; a/a = solid
            A: choosePair("A", "a", .45),

            // W = simplified warm-pigment modifier
            W: choosePair("W", "w", .25)
        };
    }

    function phenotype(genes) {
        const homo = (locus, allele) =>
            genes[locus].every(a => a === allele);

        const has = (locus, allele) =>
            genes[locus].includes(allele);

        let base;

        if (homo("W", "W")) base = "cream";
        else if (has("W", "W")) base = "red";
        else if (homo("B", "b")) {
            base = homo("D", "d") ? "lilac" : "chocolate";
        } else {
            base = homo("D", "d") ? "blue" : "black";
        }

        const pattern = has("A", "A") ? "tabby" : "solid";

        const fur = homo("L", "l") ? "long" : "short";

        // S = white spotting
        let whiteAmount;

        if (homo("S", "S")) {
            whiteAmount = "high white";
        } else if (has("S", "s")) {
            // Use the genes to choose a consistent result.
            whiteAmount = genes["B"].filter(a => a === "B").length === 1
                ? "low white"
                : "white markings";
        } else {
            whiteAmount = "no white";
        }

        return { base, pattern, fur, whiteAmount };
    }

    // choose base based on cat's age/fur length
    function getCatArtwork(cat) {
        const age = cat.age ?? 0;

        const isLongHair =
            cat.genes?.L?.[0] === "l" &&
            cat.genes?.L?.[1] === "l";

        const hairLength = isLongHair ? "lh" : "sh";

        let ageGroup;

        if (age < 6) {
            ageGroup = "kitten";
        } else if (age < 12) {
            ageGroup = "apprentice";
        } else {
            ageGroup = "adult";
        }

        return `${hairLength}-${ageGroup}`;
    }

    // Get possible name prefixes based on the cat's appearance.
    function getCatPrefixChoices(genes) {
        const p = phenotype(genes);

        const prefixes = [
            ...(NAMES.prefixWhite[p.whiteAmount] || []),
            ...(NAMES.prefixPattern[p.pattern] || []),
            ...(NAMES.prefixesByColor[p.base] || []),
            ...(NAMES.defaultPrefixes || [])
        ];

        // Remove duplicate prefixes.
        return [...new Set(prefixes)];
    }

    // Warrior suffixes with personality and skill weights
    // Keep consistent with names at the top
    function chooseWarriorSuffix(cat) {
        const weights = { ...NAMES.warriorSuffixWeights };

        // Personality makes certain suffixes more likely
        for (const suffix of NAMES.personalitySuffixes[cat.personality] || []) {
            weights[suffix] = (weights[suffix] || 1) + 3;
        }

        // Strong skills make related suffixes more likely
        for (const [skill, suffixes] of Object.entries(NAMES.skillSuffixes)) {
            if (cat.skills[skill] >= 7) {
                for (const suffix of suffixes) {
                    weights[suffix] = (weights[suffix] || 1) + 2;
                }
            }
        }

        // Weighted random selection
        const entries = Object.entries(weights);
        const totalWeight = entries.reduce(
            (total, [, weight]) => total + weight,
            0
        );

        let roll = Math.random() * totalWeight;

        for (const [suffix, weight] of entries) {
            roll -= weight;

            if (roll <= 0) {
                return suffix;
            }
        }

        return pick(Object.keys(weights));
    }

    function getUniquePrefix(genes, reservedPrefixes = []) {
        // Get prefixes that match the cat's appearance
        const preferredPrefixes = getCatPrefixChoices(genes);

        // Find prefixes that haven't already been used
        const usedPrefixes = [...state.cats.map(cat => cat.prefix), ...reservedPrefixes];

        const availablePrefixes = preferredPrefixes.filter(prefix =>
            !usedPrefixes.includes(prefix)
        );

        // Use an unused matching prefix if possible
        if (availablePrefixes.length > 0) {
            return pick(availablePrefixes);
        }

        // If all matching prefixes are used, reuse one
        return pick(preferredPrefixes);
    }

    function makeCat(overrides = {}) {
        const sex = overrides.sex || pick(["female", "male"]);
        const age = overrides.age ?? rand(12, 48);
        const genes = overrides.genes || randomGenes();
        const traits = phenotype(genes);
        const coatShade = overrides.coatShade || CatRenderer.chooseCoatColor(traits.base);
        const whiteMarking = overrides.whiteMarking ?? (() => {
            const variants = {
                "no white": [null],
                "low white": ["socks-full", "socks-bib", "sansa", "bootfl"],
                "white markings": ["winter", "tuxedo", "maskmantle"],
                "high white": ["white", "van", "winter", "van-2", "mustache", "piebald"]
            };

            return pick(variants[traits.whiteAmount] || [null]);
        })();
        const prefix = overrides.prefix || getUniquePrefix(genes);
        const eyeColors = ["blue", "green", "amber", "gold", "copper"];

        // Choose a random eye color for the cat.
        const eyeColor = overrides.eyeColor || pick(eyeColors);

        // Most cats have matching eyes; some have heterochromia.
        const otherEyeColor = overrides.rightEyeColor ||
            (Math.random() < 0.15
                ? pick(eyeColors.filter(color => color !== eyeColor))
                : eyeColor);

        const role = overrides.rank ||
            (age < 6 ? "Kit" : age < 12 ? "Apprentice" : "Warrior");
        const personality = overrides.personality || pick(PERSONALITIES);
        const secondaryTraits = PERSONALITIES.filter(trait => trait !== personality);

        return {
            id: overrides.id || `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            prefix: prefix,
            name: overrides.name || `${prefix}${age < 6 ? "kit" : age < 12 ? "paw" : pick(NAMES.suffixes)}`,
            sex,
            age,
            rank: role,
            eyeColor,
            rightEyeColor: otherEyeColor,
            mentorId: overrides.mentorId || null,
            genes,
            coatShade,
            whiteMarking,
            personality,
            secondaryPersonality: secondaryTraits.includes(overrides.secondaryPersonality)
                ? overrides.secondaryPersonality : pick(secondaryTraits),
            senses: overrides.senses ? SensoryAccess.normalizeSenses(overrides.senses) :
                SensoryAccess.generateSenses(Math.random),
            attractionToMales: overrides.attractionToMales ?? rand(0, 100),
            attractionToFemales: overrides.attractionToFemales ?? rand(0, 100),

            skills: {
                hunting: rand(1, 5),
                fighting: rand(1, 5),
                stealth: rand(1, 5),
                healing: rand(0, 3),
                swimming: rand(0, 3),
                climbing: rand(1, 5),
                agility: rand(1, 5),
                stamina: rand(1, 5),
                curiosity: rand(1, 5),
                intuition: rand(1, 5),
                ...(overrides.skills || {})
            },

            preferences: overrides.preferences || {
                favoriteActivity: pick([
                    "hunting",
                    "exploring",
                    "training",
                    "socializing",
                    "leisuring",
                    "mischief",
                    "being alone"
                ]),
                favoriteLocation: pick(LOCATIONS).id,
                sociability: rand(1, 10),
                courage: rand(1, 10),
                independence: rand(1, 10)
            },

            health: overrides.health ?? 100,
            energy: overrides.energy ?? rand(65, 100),
            hunger: overrides.hunger ?? rand(10, 35),

            // social standing and beliefs from 0-100
            respect: overrides.respect ?? rand(35, 65),
            trust: overrides.trust ?? rand(35, 65),
            faith: overrides.faith ?? rand(35, 65),

            parents: overrides.parents || [],
            bornDay: overrides.bornDay ?? state?.day ?? 1,
            fertility: overrides.fertility ?? rand(60, 90),
            infertile: overrides.infertile ?? chance(.04),
            lastLitterDay: overrides.lastLitterDay ?? null,
            lastBreedingAttemptDay: overrides.lastBreedingAttemptDay ?? null,
            relationships: {
                crushes: [],
                bestFriends: [],
                mates: [],
                jealousyAdmiration: {},
                ...(overrides.relationships || {})
            },
            experience: overrides.experience ?? 0,
            alive: true,
            notes: overrides.notes || [],
            memories: overrides.memories || []
        };
    }

    function kitSkills() {
        return {
            hunting: 1, fighting: 1, stealth: 1, healing: 0, swimming: 0,
            agility: 1, stamina: 1, curiosity: rand(1, 3), intuition: rand(1, 3)
        };
    }

    function genesFromCreator(color, pattern, fur, white) {
        return {
            B: color === "chocolate" || color === "lilac"
                ? ["b", "b"] : ["B", "B"],

            D: color === "blue" || color === "lilac"
                ? ["d", "d"] : ["D", "D"],

            L: fur === "long" ? ["l", "l"] : ["L", "L"],

            S: white === "high"
                ? ["S", "S"]
                : white === "some" ? ["S", "s"] : ["s", "s"],

            A: pattern === "solid" ? ["a", "a"] : ["A", "a"],

            W: color === "red"
                ? ["W", "w"]
                : color === "cream" ? ["W", "W"] : ["w", "w"]
        };
    }

    function bindCreatorPersonalities() {
        const primary = $("catPersonality");
        const secondary = $("catSecondaryPersonality");
        const options = traits => traits.map(trait => new Option(prettyTrait(trait), trait));
        const updateSecondary = () => {
            const previous = secondary.value;
            const choices = PERSONALITIES.filter(trait => trait !== primary.value);
            const placeholder = new Option("Choose a trait", "");
            placeholder.disabled = true;
            secondary.replaceChildren(placeholder, ...options(choices));
            secondary.value = choices.includes(previous) ? previous : "";
            secondary.setCustomValidity("");
        };

        primary.replaceChildren(...options(PERSONALITIES));
        primary.value = "curious";
        primary.addEventListener("change", updateSecondary);
        secondary.addEventListener("change", () => secondary.setCustomValidity(""));
        updateSecondary();
    }

    function createPlayerCat(event) {
        event.preventDefault();

        const form = new FormData(event.currentTarget);
        const personality = form.get("personality");
        const secondaryPersonality = form.get("secondaryPersonality");
        if (!PERSONALITIES.includes(personality) || !PERSONALITIES.includes(secondaryPersonality) ||
            personality === secondaryPersonality) {
            const secondary = $("catSecondaryPersonality");
            secondary.setCustomValidity("Choose two different personality traits.");
            secondary.reportValidity();
            return;
        }
        const age = Number(form.get("age"));
        const name = String(form.get("name") || "").trim();
        console.log("Selected pattern:", form.get("pattern"));
        const cat = makeCat({
            name: name || undefined,
            sex: String(form.get("sex")),
            age,
            rank: age < 6 ? "Kit" : age < 12 ? "Apprentice" : "Warrior",
            personality,
            secondaryPersonality,
            senses: { vision: form.get("vision"), hearing: form.get("hearing") },
            eyeColor: String(form.get("leftEye") || "blue"),
            rightEyeColor: form.get("rightEye") === "same"
                ? String(form.get("leftEye") || "blue")
                : String(form.get("rightEye") || "blue"),
            genes: genesFromCreator(
                String(form.get("color")),
                String(form.get("pattern")),
                String(form.get("fur")),
                String(form.get("white"))
            ),
            health: 100,
            energy: 90,
            hunger: 15

        });
        console.log("Created cat genes:", cat.genes);
        console.log("Created cat phenotype:", phenotype(cat.genes));
        state.cats.push(cat);
        state.playerCatId = cat.id;
        selectedCatId = cat.id;

        cat.notes.push(`This is where ${CatPronouns.get(cat).possessive} story in WinterClan begins.`);

        logEvent(
            "cat",
            `${cat.name} arrived in WinterClan and began a new life among the clan.`
        );

        $("creatorOverlay").classList.remove("open");
        saveGame(false);
        render();
        showNotice(`Welcome to WinterClan, ${cat.name}. Your story begins today.`);
    }

    function initialState() {
        state = {
            day: 1,
            moon: 1,
            dayOfMoon: 1,
            seasonIndex: 0,
            weather: null,
            predatorRisk: null,
            pendingFootprints: [],
            pendingVigils: [],
            herbInventory: ClanHerbs.normalize(3),
            medicineDream: null,
            disaster: null,
            nextDreamDay: 3,
            prey: 12,
            clanName: "WinterClan",
            cats: [],
            exiledCats: [],
            starClan: [],
            log: [],
            playerCatId: null,
            nextBirthNumber: 1,
            storyHistory: {
                lastEventDay: -1,
                eventCooldowns: {},
                pairEvents: {}
            },
            version: SAVE_VERSION
        };

        // Each new clan begins with eight randomized founders.
        // Their general age groups and clan roles stay consistent.
        const founderRoles = [
            {
                rank: "Leader",
                minAge: 36,
                maxAge: 72
            },
            {
                rank: "Medicine Cat",
                minAge: 24,
                maxAge: 60
            },
            {
                rank: "Deputy",
                minAge: 24,
                maxAge: 60
            },
            {
                rank: "Warrior",
                minAge: 12,
                maxAge: 60
            },
            {
                rank: "Warrior",
                minAge: 12,
                maxAge: 60
            },
            {
                rank: "Apprentice",
                minAge: 6,
                maxAge: 11
            },
            {
                rank: "Kit",
                minAge: 1,
                maxAge: 5
            },
            {
                rank: "Elder",
                minAge: ELDER_MIN_AGE,
                maxAge: 120
            }
        ];

        // Generate founders one at a time so each gets a unique prefix.
        founderRoles.forEach(role => {
            const genes = randomGenes();
            const prefix = getUniquePrefix(genes);

            const cat = makeCat({
                genes,
                prefix,
                name: role.rank === "Leader"
                    ? `${prefix}star`
                    : undefined,
                age: rand(role.minAge, role.maxAge),
                rank: role.rank
            });

            state.cats.push(cat);
        });

        // Give a few founders initial relationships.
        const leader = state.cats[0];
        const deputy = state.cats[2];
        const warriors = state.cats.filter(c => c.rank === "Warrior");

        if (leader && deputy) {
            setRelationship(leader, deputy, 45);
            setRelationship(deputy, leader, 45);
        }

        if (warriors.length >= 2) {
            setRelationship(warriors[0], warriors[1], 18);
            setRelationship(warriors[1], warriors[0], 18);
        }

        // Choose a starting adult warrior as the default player cat.
        const startingCat = warriors[0] ||
            state.cats.find(c => c.age >= 12);

        state.playerCatId = startingCat?.id || null;

        // Generate introductory clan history using the new founders.
        logEvent(
            "lore",
            `${leader.name} gathered the clan beneath the cedar boughs. The season of Newleaf has begun.`
        );

        const medicineCat = state.cats.find(
            c => c.rank === "Medicine Cat"
        );

        if (medicineCat) {
            logEvent(
                "clan",
                `${medicineCat.name} speaks of old stories and signs from the stars.`
            );
        }

        logEvent(
            "cat",
            "A new life in WinterClan is about to begin."
        );
    }

    function setRelationship(a, b, value) {
        return window.Relationships.setRelationship(a, b, value);
    }

    function reactToMateDrama(mate, partner, crush) {
        if (!mate || !partner || !crush) return "";

        const mates = mate.relationships?.mates || [];
        const crushes = partner.relationships?.crushes || [];

        if (!mates.includes(partner.id)) return "";
        if (!crushes.includes(crush.id)) return "";

        const currentBond = relationship(mate, partner);
        const jealousyLoss = rand(3, 8);

        setRelationship(mate, partner, currentBond - jealousyLoss);

        return `${mate.name} feels jealous after learning ${partner.name} may have feelings for ${crush.name}. Their bond weakened.`;
    }

    function relationship(a, b) {
        return window.Relationships.relationship(a, b);
    }

    function jealousyAdmiration(a, b) {
        return window.Relationships.jealousyAdmiration(a, b);
    }

    function setJealousyAdmiration(a, b, value) {
        return window.Relationships.setJealousyAdmiration(a, b, value);
    }

    function adjustJealousyAdmiration(a, b, amount) {
        return window.Relationships.adjustJealousyAdmiration(a, b, amount);
    }

    function jealousyAdmirationLabel(value) {
        return window.Relationships.jealousyAdmirationLabel(value);
    }

    function getCat(id) {
        return state.cats.find(c => c.id === id && c.alive);
    }

    function livingCats() {
        return state.cats.filter(c => c.alive);
    }

    function clanHistoryCats() {
        return [...state.cats, ...state.starClan];
    }

    function extendGrief(cat) {
        if (cat.griefUntilDay > state.day) {
            cat.griefStartsDay ??= cat.griefUntilDay - GRIEF_DAYS;
            cat.griefUntilDay += GRIEF_DAYS;
        } else {
            cat.griefStartsDay = state.day + 1;
            cat.griefUntilDay = cat.griefStartsDay + GRIEF_DAYS;
        }
    }

    function griefAffectsRecovery(cat) {
        const start = cat.griefStartsDay ?? cat.griefUntilDay - GRIEF_DAYS;
        return state.day >= start && state.day < cat.griefUntilDay;
    }

    function queueVigilLoss(mourner, departed) {
        const vigils = state.pendingVigils ??= [];
        let vigil = vigils.find(entry => entry.day === state.day && entry.mournerId === mourner.id);
        if (!vigil) {
            vigil = { day: state.day, mournerId: mourner.id, losses: [] };
            vigils.push(vigil);
        }

        const memory = (mourner.memories ?? []).filter(entry =>
            entry.participants?.includes(departed.id) && entry.description &&
            !entry.description.includes("{") && !["clan_loss", "developed_crush"].includes(entry.event) &&
            !entry.privateOwnerId
        ).sort((a, b) => b.importance - a.importance || b.day - a.day)[0];
        vigil.losses.push({
            catId: departed.id,
            name: departed.name,
            cause: departed.deathCause,
            memory: memory?.description
        });
    }

    function recordDeath(cat, cause, fatalCondition, witnesses = []) {
        if (!cat.alive) return { revived: false, message: cause };
        const revival = Leadership.spendLife(cat, state.day, cause, fatalCondition);
        if (revival) {
            if (!revival.repeated) {
                logEvent("life lost", revival.message);
                rememberEvent(cat, "leader_life_lost", { description: revival.message, importance: 5 });
                for (const witness of [...new Set(witnesses)].filter(other => other !== cat && other.alive).slice(0, 3)) {
                    const bond = relationship(witness, cat);
                    const reaction = bond >= 35 ? "felt a rush of relief" :
                        bond <= -20 ? "backed away, shaken" : "watched in awe";
                    rememberEvent(witness, "witnessed_leader_revival", {
                        description: `${witness.name} ${reaction} when ${cat.name} began to breathe again.`,
                        participants: [cat.id], importance: 3
                    });
                }
            }
            return { revived: true, message: revival.message };
        }
        cat.alive = false;
        cat.health = 0;
        cat.deathDay = state.day;
        cat.deathCause = cause;
        state.cats = state.cats.filter(member => member !== cat);
        state.starClan.unshift(cat);
        if (state.starClan.length > STARCLAN_LIMIT) state.starClan.pop();
        state.pendingVigils = (state.pendingVigils ?? []).filter(vigil => vigil.mournerId !== cat.id);
        state.pendingApprenticeCeremonies = (state.pendingApprenticeCeremonies ?? []).filter(ceremony =>
            ceremony.apprenticeId !== cat.id && ceremony.playerId !== cat.id &&
            (!ceremony.apprentices || ceremony.apprentices.some(entry => entry.apprenticeId !== cat.id && getCat(entry.apprenticeId))));
        if (cat.pregnancy) {
            const otherParent = getCat(cat.pregnancy.otherParent.id);
            delete cat.pregnancy;
            const description = `The clan lost ${cat.name}'s unborn litter.`;
            logEvent("family", description);
            rememberEvent(otherParent, "pregnancy_loss", {
                importance: 4, description, participants: [cat.id]
            });
        }
        if (cat.age < 6 && cat.parents?.length) updateQueenRanks();

        const reactions = livingCats().map(member => {
            const bond = relationship(member, cat);
            let priority = 0;
            let reaction = "sat with the clan in silence.";
            if (member.relationships.mates?.includes(cat.id) || cat.relationships.mates?.includes(member.id)) {
                endMateTie(member, cat.id, "death");
                priority = 5;
                reaction = "kept vigil beside {member:possessive} mate.";
            } else if (areCloseRelatives(member, cat)) {
                priority = 4;
                reaction = "shared a favorite memory of {member:possessive} kin.";
            } else if (member.mentorId === cat.id || cat.mentorId === member.id) {
                priority = 3;
                reaction = "remembered the seasons they had spent training together.";
            } else if (member.relationships.secretPartners?.[cat.id] != null) {
                priority = 3;
                reaction = "stayed by the vigil long after the others had left.";
            } else if (bond >= 65 || member.relationships.bestFriends?.includes(cat.id)) {
                priority = 3;
                reaction = "left a feather beside {member:possessive} friend's nest.";
            } else if (bond >= 25) {
                priority = 2;
                reaction = "remembered the time they spent together.";
            } else if (bond <= -20) {
                priority = 1;
                reaction = "quietly paid {member:possessive} respects despite their differences.";
            }
            const playerLoss = priority >= 3 && member.id === state.playerCatId;
            const text = `${member.name} ${StoryEvents.formatText(playerLoss ? "mourned the loss." : reaction, { member })}`;
            if (priority >= 3) {
                extendGrief(member);
                if (playerLoss) queueVigilLoss(member, cat);
                rememberEvent(member, "clan_loss", {
                    description: `${cat.name} died. ${text}`,
                    importance: 4,
                    participants: [cat.id]
                });
            }
            return { priority, bond, text };
        }).sort((a, b) => b.priority - a.priority || Math.abs(b.bond) - Math.abs(a.bond));

        const vigil = reactions.slice(0, 3).map(reaction => reaction.text).join(" ");
        logEvent("loss", `${cause}${vigil ? ` The clan gathered to mourn. ${vigil}` : ""}`);
        updateCrushEligibility();
        return { revived: false, message: cause };
    }

    function removeClanDuties(cat) {
        const cats = livingCats();
        const leader = resolveLeadershipVacancy() ?? cats.find(member => member.rank === "Leader");
        for (const apprentice of cats.filter(member => member.rank === "Apprentice")) {
            if (apprentice.nurseryMentorship?.originalMentorId === cat.id) delete apprentice.nurseryMentorship;
            if (apprentice.mentorId !== cat.id) continue;
            const eligible = candidate => candidate !== cat && candidate !== apprentice && !candidate.quarantined &&
                candidate.health > 20 && candidate.age >= 12;
            const replacement = apprentice.medicineTrack
                ? cats.find(candidate => candidate.rank === "Medicine Cat" && eligible(candidate))
                : chooseApprenticeMentor(leader, cats, eligible);
            if (replacement) apprentice.mentorId = replacement.id;
            else delete apprentice.mentorId;
        }
        delete cat.reservedMedicineKitId;
    }

    function exileCat(cat) {
        if (!cat.alive || !state.cats.includes(cat)) return;
        // Capture the cat before ending active Clan duties and mate ties.
        state.exiledCats.push({ cat: JSON.parse(JSON.stringify(cat)), exiledDay: state.day });
        for (const id of [...cat.relationships.mates]) {
            const mate = getCat(id);
            if (mate) endMateTie(mate, cat.id, "breakup", state.day);
            endMateTie(cat, id, "breakup", state.day);
        }
        state.cats = state.cats.filter(member => member !== cat);
        if (state.playerCatId === cat.id) state.playerCatId = livingCats()[0]?.id ?? null;
        if (selectedCatId === cat.id) selectedCatId = state.playerCatId;
        removeClanDuties(cat);
        updateCrushEligibility();
    }

    function pendingVigil() {
        return state.pendingVigils?.find(vigil => vigil.mournerId === state.playerCatId);
    }

    function showVigil() {
        const vigil = pendingVigil();
        const mourner = getCat(vigil?.mournerId);
        if (!mourner || !$("questCard").hidden) return false;

        const names = new Intl.ListFormat("en").format(vigil.losses.map(loss => loss.name));
        const companion = !mourner.quarantined && livingCats()
            .filter(cat => cat !== mourner && !cat.quarantined && relationship(mourner, cat) >= 25)
            .sort((a, b) => relationship(mourner, b) - relationship(mourner, a))[0];
        const participants = { mourner };
        const choices = [{ id: "speak", text: "Share a remembrance" }];
        if (companion) choices.push({ id: "sit", text: `Sit with ${companion.name}` });
        choices.push({ id: "quiet", text: "Keep a quiet vigil" });

        const dialogue = {
            start: {
                text: `At dusk, the clan gathers to remember ${names}. ${mourner.name} settles near the center of the clearing.`,
                decisionMaker: "mourner",
                choices: [{ text: "Remember what you shared", next: "loss0" }]
            }
        };
        vigil.losses.forEach((loss, index) => {
            const role = `departed${index}`;
            participants[role] = state.starClan.find(cat => cat.id === loss.catId);
            dialogue[`loss${index}`] = {
                speaker: role,
                decisionMaker: "mourner",
                text: loss.memory
                    ? `${loss.cause} One memory comes back to ${mourner.name}. “${loss.memory}”`
                    : `${loss.cause} ${mourner.name} takes a moment to remember ${loss.name}.`,
                choices: index === vigil.losses.length - 1 ? choices :
                    [{ text: "Remember the next cat", next: `loss${index + 1}` }]
            };
        });

        StoryEvents.showStoryEvent({ title: "The Clan Vigil", dialogue }, participants, choice => {
            state.pendingVigils = state.pendingVigils.filter(entry => entry !== vigil);
            const departedIds = vigil.losses.map(loss => loss.catId);
            let description = `${mourner.name} kept a quiet vigil for ${names}.`;
            if (choice.id === "speak") {
                description = `${mourner.name} shared a memory of ${names} with the clan.`;
                for (const loss of vigil.losses) {
                    const departed = state.starClan.find(cat => cat.id === loss.catId);
                    if (departed) {
                        departed.vigilTribute = {
                            mournerName: mourner.name,
                            text: loss.memory || `${mourner.name} spoke for ${loss.name} at the vigil.`
                        };
                    }
                }
            } else if (choice.id === "sit" && companion) {
                description = `${companion.name} sat with ${mourner.name} at the vigil for ${names}.`;
                setRelationship(mourner, companion, relationship(mourner, companion) + 3);
                rememberEvent(companion, "clan_vigil", {
                    description, importance: 3, participants: [mourner.id, ...departedIds]
                });
            }
            rememberEvent(mourner, "clan_vigil", {
                description, importance: 4, participants: companion && choice.id === "sit"
                    ? [...departedIds, companion.id] : departedIds
            });
            logEvent("vigil", description);
            saveGame(false);
            switchView("camp");
            render();
            showNotice(description);
        });
        return true;
    }

    function selectedCat() {
        return getCat(selectedCatId || state.playerCatId) || livingCats()[0];
    }

    function playerCat() {
        return getCat(state.playerCatId) || selectedCat();
    }

    function logEvent(type, text, care) {
        state.log.unshift({
            day: state.day,
            season: SEASONS[state.seasonIndex],
            type,
            text,
            ...(care && { care })
        });

        if (state.log.length > 120) state.log.length = 120;
    }

    function showNotice(text) {
        $("notice").innerHTML = NarrativeText.toHtml(text);

        clearTimeout(noticeTimer);
        $("notice").classList.add("notice-pop");

        noticeTimer = setTimeout(
            () => $("notice").classList.remove("notice-pop"),
            500
        );
    }

    function seasonName() {
        return SEASONS[state.seasonIndex];
    }

    function currentDate() {
        return `${seasonName()} · Day ${state.day}`;
    }

    function prettyTrait(s) {
        return s.charAt(0).toUpperCase() + s.slice(1);
    }

    function geneText(genes, locus) {
        return genes[locus].join("");
    }

    function geneDescription(cat) {
        const p = phenotype(cat.genes);
        return `${p.base} ${p.pattern}, ${p.fur} fur, ${p.whiteAmount}`;
    }

    function catColor(cat) {
        const p = phenotype(cat.genes);

        if (p.whiteAmount === "high white") return "#e8e5d8";

        return COLORS[p.base]?.hex || "#b2a4a8";
    }

    function render() {
        $("advanceDayBtn").disabled = Boolean(state.clanExtinct);
        $("seasonLabel").textContent = currentDate();
        $("foodLabel").textContent = `Prey: ${state.prey}`;
        $("foodForecast").textContent = mealForecastText();

        renderStats();
        renderCamp();
        renderRoster();
        renderBreeding();
        renderTerritory();
        renderMedicineAlert();
        if (selectedView === "medicine") renderMedicineDen();
        renderChronicle();
        if (selectedView === "starclan") renderStarClan();
    }

    function renderStats() {
        const cats = livingCats();
        const kits = cats.filter(c => c.rank === "Kit").length;
        const adults = cats.filter(c => c.age >= 12).length;

        const avgHealth = cats.length
            ? Math.round(cats.reduce((n, c) => n + c.health, 0) / cats.length)
            : 0;

        const stats = [
            ["Living cats", cats.length, `${kits} kit${kits === 1 ? "" : "s"} in camp`],
            ["Clan prey", state.prey, state.prey < 6 ? "Food stores are low" : "Enough for now"],
            ["Clan morale", moraleScore(), "Based on bonds and wellbeing"],
            ["Average health", `${avgHealth}%`, `${adults} adult cats`]
        ];

        $("statsGrid").innerHTML = stats.map(([label, value, foot]) =>
            `<div class="stat-card">
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
        <div class="stat-foot">${foot}</div>
      </div>`
        ).join("");
    }

    function moraleScore() {
        const cats = livingCats();

        if (!cats.length) return 0;

        let sum = 0;
        let pairs = 0;

        for (let i = 0; i < cats.length; i++) {
            for (let j = i + 1; j < cats.length; j++) {
                sum += relationship(cats[i], cats[j]);
                pairs++;
            }
        }

        const bond = pairs ? sum / pairs : 0;
        const health = cats.reduce((n, c) => n + c.health, 0) / cats.length;

        return `${Math.round(clamp(55 + bond * .18 + (health - 70) * .35, 0, 100))}%`;
    }
    function renderCamp() {
        const cats = livingCats();
        $("vigilBtn").hidden = !pendingVigil();

        $("campGreeting").textContent = state.clanExtinct ? CLAN_ENDING : state.day === 1
            ? "The forest is waking."
            : `${seasonName()} brings another day.`;

        $("campSummary").textContent =
            `${state.clanName} currently has ${cats.length} living cats.`;

        $("campEvents").innerHTML = state.log.slice(0, 5).map(eventHtml).join("") ||
            `<p class="empty-state">A quiet day in camp.</p>`;

        const c = playerCat();

        renderCampAlert(c);
        renderDeputyAppointment(c);
        renderLeaderAppointment(c);
        renderLeaderDuties(c);
        $("selectedCatCard").innerHTML = c
            ? miniProfileHtml(c)
            : `<p class="empty-state">No cats remain.</p>`;

        if (c) {
            const miniCanvas = $("miniProfileCatCanvas");

            if (miniCanvas) {
                renderCatPortrait(miniCanvas, c);
            }
        }
    }


    function chronicleCare(event) {
        if (event.care) return event.care;
        const text = event.text ?? "";
        if (event.type === "condition") {
            const onset = /^(.+) began showing signs of [^.]+\.$/.exec(text);
            if (onset) return { patientName: onset[1], step: "onset" };
            const admission = /^(.+) is resting in the medicine cat's den\.$/.exec(text);
            if (admission) return { patientName: admission[1], step: "admission" };
        }
        if (event.type === "treatment") {
            const treatment = /(?: managed to [^.]+ for | provided basic care for )(.+?)\.(?: Recovery has begun\.| The condition is stabilized for now\.)/.exec(text) ??
                / gave (.+?) (?:the final dose\.|dose \d+ of \d+\.|a remedy to help recovery along\.)/.exec(text) ??
                / did not help (.+?)\./.exec(text);
            if (treatment && !/^(himself|herself|themself|themselves)$/.test(treatment[1])) {
                return { patientName: treatment[1], step: "treatment" };
            }
        }
    }

    function chronicleEntries(events) {
        const notes = events.map(chronicleCare);
        const idsByName = new Map();
        for (const note of notes) {
            if (!note?.patientId) continue;
            if (!idsByName.has(note.patientName)) idsByName.set(note.patientName, note.patientId);
            else if (idsByName.get(note.patientName) !== note.patientId) idsByName.set(note.patientName, null);
        }
        const groups = new Map();
        const entries = [];
        for (const [index, event] of events.entries()) {
            const note = notes[index];
            if (!note || (!note.patientId && idsByName.get(note.patientName) === null)) {
                entries.push(event);
                continue;
            }
            const patient = note.patientId ?? idsByName.get(note.patientName) ?? `legacy:${note.patientName}`;
            if (!groups.has(patient)) {
                groups.set(patient, { ...event, notes: [] });
                entries.push(groups.get(patient));
            }
            groups.get(patient).notes.push({ ...note, text: event.text });
        }
        const order = { onset: 0, admission: 1, treatment: 2 };
        return entries.map(event => event.notes?.length > 1 ? {
            type: "medicine den",
            text: event.notes.reverse().sort((a, b) => order[a.step] - order[b.step]).map(note => note.text).join(" ")
        } : event);
    }

    function renderChronicle() {
        const days = new Map();
        for (const event of state.log) {
            if (!days.has(event.day)) days.set(event.day, []);
            days.get(event.day).push(event);
        }

        $("chronicleList").innerHTML = Array.from(days.values(), events => `
            <section class="chronicle-day">
                <header class="chronicle-day-heading">
                    <h4>Day ${escapeHtml(events[0].day)}</h4>
                    <span class="chronicle-day-season">${escapeHtml(events[0].season)}</span>
                </header>
                <ul class="chronicle-day-events">
                    ${chronicleEntries(events).map(event => `
                        <li class="chronicle-record">
                            <span class="chronicle-record-type">${escapeHtml(eventTypeLabel(event.type))}</span>
                            <p class="chronicle-record-text">${NarrativeText.toHtml(String(event.text ?? "").trim())}</p>
                        </li>
                    `).join("")}
                </ul>
            </section>
        `).join("") || `<p class="empty-state">No clan history yet!</p>`;
    }

    function renderStarClan() {
        $("starClanCount").textContent = `${state.starClan.length} / ${STARCLAN_LIMIT} remembered`;
        $("starClanRoster").innerHTML = state.starClan.map(cat => `
            <article class="chronicle-entry">
                <span class="chronicle-date">${cat.deathDay == null ? "Earlier loss" : `Day ${cat.deathDay}`}</span>
                <div class="chronicle-text">
                    <strong>${escapeHtml(cat.name)}</strong>
                    <div class="chronicle-type">${escapeHtml(rankLabel(cat))} · ${ageLabel(cat.age)}</div>
                    ${cat.deathCause ? `<div>${escapeHtml(cat.deathCause)}</div>` : ""}
                    ${cat.vigilTribute ? `
                        <p><strong>Remembered by ${escapeHtml(cat.vigilTribute.mournerName)}</strong><br>
                        ${escapeHtml(cat.vigilTribute.text)}</p>` : ""}
                </div>
            </article>
        `).join("") || '<p class="empty-state">No cats have joined StarClan yet.</p>';
    }

    function eventTypeLabel(type) {
        if (type === "kit_adoption") return "adoption";
        return type === "cat" ? "daily life" : type;
    }

    function eventHtml(e) {
        return `<div class="event-item">
      <span class="event-dot"></span>
      <div>
        ${NarrativeText.toHtml(e.text)}
        <small>${escapeHtml(e.season)} · Day ${e.day} · ${escapeHtml(eventTypeLabel(e.type))}</small>
      </div>
    </div>`;
    }

    function miniProfileHtml(c) {
        const note = c.notes?.at(-1);
        return `<div class="selected-cat-summary">
      <div class="selected-cat-portrait">
        <canvas id="miniProfileCatCanvas" aria-hidden="true"></canvas>
      </div>
      <div>
        <h3 class="profile-name">${escapeHtml(c.name)}</h3>
        <div class="profile-meta">${escapeHtml(rankLabel(c))} · ${escapeHtml(c.sex)} · ${ageLabel(c.age)}</div>
        <div class="tag-row">
          ${c.rank === "Leader" ? `<span class="tag">${Leadership.lifeLabel(c)}</span>` : ""}
          <span class="tag">${escapeHtml(c.personality)}</span>
          ${c.secondaryPersonality ? `<span class="tag">${escapeHtml(c.secondaryPersonality)}</span>` : ""}
        </div>
        <button type="button" class="button small selected-cat-profile" data-open-cat="${escapeHtml(c.id)}">View full profile</button>
      </div>
    </div>
    ${note ? `<div class="selected-cat-note">
      <h4>Latest note</h4>
      <p>${escapeHtml(note)}</p>
    </div>` : ""}`;
    }

    function catDescription(c, p = phenotype(c.genes)) {
        const allWhite = c.whiteMarking === "white" || p.pattern === "white";
        const color = allWhite || p.whiteAmount === "high white" ? "white" : p.base;
        const article = /^[aeiou]/i.test(c.personality) ? "an" : "a";
        const pattern = p.pattern === "solid" ? "a solid coat" : `${p.pattern} markings`;
        const coat = allWhite ? `${p.fur} fur` : `${pattern} and ${p.fur} fur`;
        return `${c.name} is ${article} ${c.personality} ${color} cat with ${coat}.`;
    }

    function catArtworkTraits(cat) {
        return {
            ...phenotype(cat.genes),
            coatShade: cat.coatShade,
            whiteMarking: cat.whiteMarking,
            eyeColor: cat.eyeColor,
            rightEyeColor: cat.rightEyeColor
        };
    }

    function renderCatPortrait(canvas, cat) {
        CatRenderer.renderIcon(canvas, catArtworkTraits(cat), { artwork: getCatArtwork(cat) });
    }

    function observeRosterPortraits(roster, cats) {
        const canvases = [...roster.querySelectorAll("canvas")];
        if (!("IntersectionObserver" in window)) {
            canvases.forEach((canvas, index) => renderCatPortrait(canvas, cats[index]));
            return;
        }

        const catsByCanvas = new Map(canvases.map((canvas, index) => [canvas, cats[index]]));
        rosterPortraitObserver = new IntersectionObserver((entries, observer) => {
            if (rosterPortraitObserver !== observer || selectedView !== "clan" || roster.closest("[hidden]")) return;
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer.unobserve(entry.target);
                renderCatPortrait(entry.target, catsByCanvas.get(entry.target));
                catsByCanvas.delete(entry.target);
            }
        }, { rootMargin: "120px" });
        canvases.forEach(canvas => rosterPortraitObserver.observe(canvas));
    }

    function renderRoster() {
        if (selectedView !== "clan") return;

        rosterPortraitObserver?.disconnect();
        rosterPortraitObserver = undefined;
        const cat = clanProfileOpen ? selectedCat() : null;
        $("clanRosterIntro").hidden = Boolean(cat);
        $("clanRosterPanel").hidden = Boolean(cat);
        $("catDetails").hidden = !cat;

        if (cat) {
            const details = $("catDetails");
            const mentorOpen = profileView.catId === cat.id && details.querySelector(".profile-mentor")?.open;
            if (profileView.catId !== cat.id) {
                profileView = { catId: cat.id, tab: "overview", filter: "all", shared: "", showAll: false };
            }

            details.innerHTML = fullProfileHtml(cat);
            if (mentorOpen) details.querySelector(".profile-mentor")?.setAttribute("open", "");
            CatRenderer.renderCat($("fullProfileCatCanvas"), catArtworkTraits(cat), {
                artwork: getCatArtwork(cat), frameBody: true
            });
            const catsById = new Map(clanHistoryCats().map(other => [other.id, other]));
            details.querySelectorAll("[data-profile-portrait]").forEach(canvas => {
                const other = catsById.get(canvas.dataset.profilePortrait);
                if (other?.genes) renderCatPortrait(canvas, other);
            });
            return;
        }

        const filter = $("rankFilter").value;
        const cats = livingCats();
        const queens = filter === "Queen" ? queenDutyCats(cats) : null;
        const visibleCats = cats
            .filter(c => filter === "all" || rankLabel(c) === filter || queens?.has(c))
            .sort((a, b) => {
                const rankOrder = RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank);
                if (rankOrder) return rankOrder;
                const ageOrder = a.rank === "Medicine Cat" || a.rank === "Warrior" ? b.age - a.age : 0;
                return ageOrder || a.name.localeCompare(b.name);
            });

        $("catCount").textContent = visibleCats.length;
        const roster = $("catRoster");
        roster.innerHTML = visibleCats.map(c => `<button type="button" class="roster-cat" data-select-cat="${escapeHtml(c.id)}">
            <span class="roster-cat-art"><canvas aria-hidden="true"></canvas></span>
            <span class="roster-cat-info">
                <strong>${escapeHtml(c.name)}</strong>
                <span class="muted">${escapeHtml(rankLabel(c))} · ${ageLabel(c.age)}</span>
                ${c.health < 40 ? '<span class="tag">Unwell</span>' : ""}
            </span>
        </button>`).join("") || '<p class="empty-state">No cats match this filter.</p>';
        observeRosterPortraits(roster, visibleCats);
    }

    function fullProfileHtml(c) {
        const skills = Object.entries(c.skills)
            .filter(([k]) =>
                ["hunting", "fighting", "stealth", "healing", "swimming", "climbing", "agility", "stamina"].includes(k)
            );
        const conditions = CatConditions.describe(c, state.day);
        if (c.pregnancy) conditions.push(`Expecting kits on Day ${c.pregnancy.dueDay}\nCurrently staying off patrols`);
        if (c.griefUntilDay > state.day) conditions.push("grieving · slower daily energy recovery");
        if (c.rank === "Prisoner") conditions.push(`Confined to camp until Day ${c.prisonUntilDay}`);
        if (c.discipline?.chores > 0) conditions.push(`Probationary chores remaining: ${c.discipline.chores}`);
        if (ClanDiscipline.supervisedKit(c, state.day)) conditions.push("Under nursery supervision");
        if (c.rank === "Kit" && ClanDiscipline.progressAge(c) > 6 && c.age < ClanDiscipline.progressAge(c)) {
            conditions.push(`Apprenticeship delayed until ${ClanDiscipline.progressAge(c)} moons`);
        }

        const isPlayer = c.id === state.playerCatId;
        const profileTabs = isPlayer ? ["Overview", "Goals", "Relationships", "Memories"] :
            ["Overview", "Relationships", "Memories"];
        const activeTab = profileTabs.find(label => label.toLowerCase() === profileView.tab)?.toLowerCase() ?? "overview";
        const viewpoint = playerCat();
        const talkedToday = viewpoint && talkedToClanmateToday(viewpoint, c);

        return `<button type="button" class="button small" data-profile-back>← Back to clan roster</button>
    <header class="cat-profile-hero">
      <div class="profile-illustration">
        <canvas id="fullProfileCatCanvas" aria-hidden="true"></canvas>
      </div>
      <div class="profile-heading">
        <h3 class="profile-name" id="catProfileName" tabindex="-1">${escapeHtml(c.name)}</h3>
        <div class="profile-meta">${escapeHtml(rankLabel(c))} · ${escapeHtml(c.sex)} · ${ageLabel(c.age)}</div>
        <div class="tag-row">
          ${c.rank === "Leader" ? `<span class="tag">${Leadership.lifeLabel(c)}</span>` : ""}
          <span class="tag">${escapeHtml(c.personality)}</span>
          ${c.secondaryPersonality ? `<span class="tag">${escapeHtml(c.secondaryPersonality)}</span>` : ""}
          ${isPlayer ? '<span class="tag">your viewpoint</span>' : ""}
        </div>
        <div class="action-row profile-actions">
          ${!isPlayer && c.alive && !c.quarantined && viewpoint && !viewpoint.quarantined ? `
            <button type="button" class="button primary small" data-spend-time="${escapeHtml(c.id)}"${talkedToday ? " disabled" : ""}>
              ${talkedToday ? "Already talked today" : "Spend time together"}
            </button>` : ""}
          ${isPlayer ? "" : `<button class="button small" data-play-as="${escapeHtml(c.id)}">Play as this cat</button>`}
          <button class="button small" data-promote="${escapeHtml(c.id)}">Change rank</button>
        </div>
        ${c.rank === "Apprentice" ? profileApprenticeControls(c, isPlayer) : ""}
      </div>
    </header>
    ${conditions.length && activeTab !== "overview" ? `
      <section class="profile-section"><h4>Conditions</h4>${profileConditionList(conditions)}</section>` : ""}
    <nav class="profile-tabs" aria-label="Cat profile">
      ${profileTabs.map(label => {
          const tab = label.toLowerCase();
          return `<button type="button" class="profile-tab" data-profile-tab="${tab}"
              aria-controls="profilePanel" aria-current="${activeTab === tab ? "true" : "false"}">${label}</button>`;
      }).join("")}
    </nav>
    <div id="profilePanel" tabindex="-1">
      ${activeTab === "goals" ? profileGoalsHtml(c) :
          activeTab === "relationships" ? profileRelationshipsHtml(c) :
          activeTab === "memories" ? profileMemoriesHtml(c) : profileOverviewHtml(c, skills, conditions)}
    </div>`;
    }

    function profileConditionList(conditions) {
        return `<ul class="profile-conditions" role="list">${conditions.map(condition => `
          <li><span class="profile-warning-icon" aria-hidden="true">!</span><span>${escapeHtml(condition)}</span></li>`).join("")}</ul>`;
    }

    function profileSensoryAccess(cat) {
        if (!SensoryAccess.hasSensoryLoss(cat)) return "";
        const { vision, hearing } = cat.senses;
        const descriptions = [
            vision === "absent" ? "Blind" : vision === "partial" ? "Low vision" : "",
            hearing === "absent" ? "Deaf" : hearing === "partial" ? "Hard of hearing" : ""
        ].filter(Boolean);
        const cue = SensoryAccess.activeCue(cat);
        const labels = SensoryAccess.CUE_LABELS;
        const retraining = SensoryAccess.retrainingSkills(cat);
        return `
            <p>${descriptions.join(" · ")}</p>
            ${retraining.length ? `<p>Relearning ${escapeHtml(retraining.join(", "))}.</p>` : ""}
            ${cat.knowsPinewoodRoute ? "<p>Familiar with the Pinewood trail.</p>" : ""}
            ${cat.id === state.playerCatId ? `
                <label for="preferredSensoryCue">Preferred cue</label>
                <select id="preferredSensoryCue">
                    ${SensoryAccess.cueOptions(cat).map(option =>
                        `<option value="${option}"${option === cue ? " selected" : ""}>${labels[option]}</option>`).join("")}
                </select>
            ` : `<p>Preferred cue · ${labels[cue]}</p>`}
        `;
    }

    function profileApprenticeControls(c, isPlayer) {
        const mentor = getCat(c.mentorId);
        const practice = isPlayer ? "" : ApprenticeExams.practiceStatus(c, state.day);
        return `<details class="profile-mentor">
          <summary>Mentor &amp; exams</summary>
          <p>Mentor: ${escapeHtml(mentor?.name || "Unassigned")}</p>
    ${ApprenticeExams.isCandidate(c) ? `
      <p><strong>Warrior exam</strong> · ${escapeHtml(ApprenticeExams.status(c, state.day))}</p>
      ${practice ? `<p><strong>Practice goal</strong> · ${escapeHtml(practice)}</p>` : ""}
    ` : ""}
    ${MedicineExams.isCandidate(c) ? `
      <p><strong>Medicine cat exam</strong> · ${escapeHtml(medicineExamStatus(c))}</p>
      ${isPlayer && MedicineExams.canAttempt(c, state.day) && canPatrol(c) && medicineExamSupervisor(c) ? `
        <button type="button" class="button primary small" id="medicineExamBtn">
          ${c.medicineExam?.answers?.length ? "Continue herb quiz" : "Take herb quiz"}
        </button>
      ` : ""}
    ` : ""}
    <button
      class="button small"
      data-assign-mentor="${escapeHtml(c.id)}"
    >
      Assign Mentor
    </button>
        </details>`;
    }

    function mentorshipGoalDescription(cat) {
        const apprentice = getCat(cat.mentorshipGoal?.apprenticeId);
        if (apprentice?.rank !== "Apprentice" ||
            (apprentice.mentorId !== cat.id && apprentice.nurseryMentorship?.originalMentorId !== cat.id)) return "";
        return `Guide ${apprentice.name} through apprenticeship.`;
    }

    function profileGoalsHtml(cat) {
        const entries = [];
        const investigations = ClanIncidents.openPatrolCases(cat);
        const practice = ApprenticeExams.practiceStatus(cat, state.day);
        if (practice) entries.push({ title: "Warrior exam practice", description: practice });

        const social = cat.socialGoal;
        const other = getCat(social?.targetId);
        if (other && state.day < social.expiresDay) {
            if (social.kind === "grief" && other.griefUntilDay > state.day) {
                entries.push({ title: "Check in on a grieving cat", description: `Offer ${other.name} company when they're ready.` });
            } else if (social.kind === "amends" && Relationships.grudgeWith(other, cat)?.grievances.some(entry =>
                entry.incidentId === social.incidentId && !entry.privateOwnerId)) {
                const timing = social.retryDay > state.day ? ` Give them space until Day ${social.retryDay}.` : "";
                entries.push({ title: "Make amends", description: `Speak with ${other.name} about what happened.${timing}` });
            }
        }

        const aspiration = mentorshipGoalDescription(cat);
        if (aspiration) {
            const apprentice = getCat(cat.mentorshipGoal.apprenticeId);
            const timing = apprentice.mentorId === cat.id ? "" : " Paused while another cat is mentoring them.";
            entries.push({ title: "Mentorship aspiration", description: aspiration + timing });
        }
        if (cat.familyGoalDay != null) {
            entries.push({ title: "Raise a family", description: cat.pregnancy
                ? `Prepare for the litter due on Day ${cat.pregnancy.dueDay}.`
                : "Consider adoption or raising a litter together." });
        }

        return `<section class="profile-card">
            <h4>Goals</h4>
            ${entries.length ? `<ul class="profile-card-list">
                ${entries.map(({ title, description }) => `<li><strong>${escapeHtml(title)}</strong>
                    <p>${escapeHtml(description)}</p></li>`).join("")}
            </ul>` : "<p>No current goals.</p>"}
            ${ClanIncidents.pendingPatrolConfession(cat) ?
                '<button type="button" class="button small" data-patrol-confession>Speak privately to Clan leadership</button>' : ""}
            ${investigations.map(incident =>
                `<button type="button" class="button small" data-patrol-investigation="${escapeHtml(incident.id)}">
                    Investigate ${escapeHtml(incident.patientName)}’s disappearance
                </button>`).join("")}
        </section>`;
    }

    function profileOverviewHtml(c, skills, conditions) {
        const p = phenotype(c.genes);
        const recentNote = c.notes.at(-1);
        const quirk = ClanQuirks.profile(c, getCat(state.playerCatId));
        const connections = profileRelationshipCards(c, "all").slice(0, 3);
        const latest = visibleProfileMemories(c)[0];
        const aspiration = c.id === state.playerCatId ? "" : mentorshipGoalDescription(c);
        const fertilityFinding = FamilyPlanning.knownFinding(c, playerCat());
        return `
    <div class="profile-bio">
      <p>${escapeHtml(catDescription(c, p))}</p>
      ${aspiration ? `<p><strong>Aspiration</strong> · ${escapeHtml(aspiration)}</p>` : ""}
      ${recentNote || quirk ? `<div class="profile-highlights">
        ${recentNote ? `<section class="profile-highlight profile-highlight-activity">
          <h4><span class="profile-highlight-icon" aria-hidden="true">&#9719;</span> Recent activity</h4>
          <p>${escapeHtml(recentNote)}</p>
        </section>` : ""}
        ${quirk ? `<section class="profile-highlight profile-highlight-quirk">
          <h4><span class="profile-highlight-icon" aria-hidden="true">&#10022;</span> Discovered quirk</h4>
          <p><strong>${escapeHtml(quirk.title)}</strong>${quirk.description ? ` · ${escapeHtml(quirk.description)}` : ""}</p>
          ${quirk.motive ? `<p class="profile-quirk-motive"><strong>Hidden motive</strong> · ${escapeHtml(quirk.motive)}</p>` : ""}
        </section>` : ""}
      </div>` : ""}
    </div>
    <div class="profile-overview-grid">
      <section class="profile-card">
        <h4>Wellbeing</h4>
      ${meterHtml("Health", c.health)}
      ${meterHtml("Energy", c.energy)}
      ${meterHtml("Hunger", 100 - c.hunger)}
      ${profileSensoryAccess(c)}
      ${fertilityFinding ? `<p><strong>Private fertility finding</strong> · ${fertilityFinding === "infertile"
        ? "Unable to conceive biological kits." : "No fertility barrier found."}</p>` : ""}
      <div style="margin-top: 20px;">${conditions.length ? profileConditionList(conditions) : ""} </div>
      </section>
      <section class="profile-card">
        <h4>Standing &amp; Beliefs</h4>
        ${meterHtml("Respect", c.respect ?? 50)}
        ${meterHtml("Trust", c.trust ?? 50)}
        ${meterHtml("Faith", c.faith ?? 50)}
      </section>
      <section class="profile-card">
        <h4>Skills</h4>
      <div class="trait-grid">
        ${skills.map(([k, base]) => {
            const value = CatConditions.skill(c, k);
            return `<div class="trait">
            <div class="trait-label">${prettyTrait(k)}</div>
            <div class="trait-value">${value}/10${value < base ? ` (base ${base})` : ""}</div>
            <div class="meter"><span style="width:${value * 10}%"></span></div>
          </div>`;
        }).join("")}
      </div>
      </section>
      <section class="profile-card">
        <h4>Visible traits</h4>
      <div class="trait-grid">
        ${traitHtml("Primary personality", c.personality)}
        ${c.secondaryPersonality ? traitHtml("Secondary personality", c.secondaryPersonality) : ""}
        ${traitHtml("Left eye", c.eyeColor || "unknown")}
        ${traitHtml("Right eye", c.rightEyeColor || c.eyeColor || "unknown")}
        ${traitHtml("Coat color", p.base)}
        ${traitHtml("Pattern", p.pattern)}
        ${traitHtml("Fur length", p.fur)}
        ${traitHtml("White markings", p.whiteAmount)}
      </div>
      </section>
      <section class="profile-card">
        <h4>Genetic profile</h4>
      <div class="trait-grid">
        ${["B", "D", "L", "S", "A", "W"].map(k =>
                    traitHtml(geneNames[k], geneText(c.genes, k))
                ).join("")}
      </div>
      <p class="fine-print">
        B/b = base pigment · D/d = pigment dilution · L/l = fur length ·
        S/s = white spotting · A/a = agouti/tabby · W/w = warm-pigment modifier
      </p>
      </section>
      <section class="profile-card">
        <h4>Relationships</h4>
        ${connections.length ? `<ul class="profile-connections">${connections.map(({ other, bond, ties }) => `
          <li>
            ${profilePortraitHtml(other)}
            <span><strong>${escapeHtml(other.name)}</strong>${ties.length ? `<small>${escapeHtml(ties[0])}</small>` : ""}</span>
            <small>Bond ${signedBond(bond)}</small>
          </li>`).join("")}</ul>` : '<p class="muted">No relationships yet.</p>'}
        <button type="button" class="button small" data-profile-tab="relationships">View relationships</button>
      </section>
    </div>
    ${latest ? `<section class="profile-card profile-latest-memory">
      <h4>Latest memory</h4>
      <p>${latest.day == null ? "" : `Day ${escapeHtml(latest.day)} · `}${escapeHtml(profileMemoryTitle(latest))}</p>
      <button type="button" class="button small" data-profile-tab="memories">View memories</button>
    </section>` : ""}`;
    }

    function profilePortraitHtml(cat) {
        if (!cat.genes) return "";
        return `<span class="profile-portrait"><canvas data-profile-portrait="${escapeHtml(cat.id)}" aria-hidden="true"></canvas></span>`;
    }

    function signedBond(bond) {
        return bond > 0 ? `+${bond}` : bond;
    }

    function profileControl(key, value, label, activeValue) {
        return `<button type="button" class="button small profile-control"
            data-profile-${key}="${escapeHtml(value)}"
            aria-pressed="${value === activeValue}">${escapeHtml(label)}</button>`;
    }

    function knowsAdmirer(cat, admirerId) {
        const knowsRumor = cat?.relationships.knownGossip?.some(rumor =>
            rumor.type === "crush" && rumor.subjectId === admirerId && rumor.targetId === cat.id
        );
        return knowsRumor || cat?.memories?.some(memory =>
            ["admirer_conversation", "mutual_confession", "rejected_confession"].includes(memory.event) &&
            memory.participants?.includes(admirerId)
        );
    }

    function visibleCrush(from, to) {
        return from.relationships.crushes?.includes(to.id) &&
            (to.id !== state.playerCatId || knowsAdmirer(to, from.id));
    }

    function describeRelationship(cat, other, bond, feeling, { mate, bestFriend, rivalries, grievance, crush, knownAdmirer }) {
        const past = !cat.alive || !other.alive;
        const bondDescriptions = {
            "close bond": past ? "felt close to" : "feels close to",
            friendly: past ? "got along with" : "gets along with",
            neutral: past ? "had a neutral bond with" : "has a neutral bond with",
            strained: past ? "had a strained relationship with" : "has a strained relationship with",
            "very strained": past ? "had a very strained relationship with" : "has a very strained relationship with"
        };
        const name = other.name;
        let description = `${cat.name} ${bondDescriptions[relationshipLabel(bond)]} ${name}.`;

        if (crush && bestFriend) {
            description = `${cat.name} ${past ? "had" : "has"} a crush on ${CatPronouns.get(cat).possessive} best friend, ${name}.`;
        } else if (mate) {
            description = other.alive
                ? `${cat.name} and ${name} are mates.`
                : `${name} was ${cat.name}'s mate.`;
        } else if (crush) {
            description = `${cat.name} ${past ? "had" : "has"} a crush on ${name}.`;
        } else if (bestFriend) {
            description = `${cat.name} ${past ? "considered" : "considers"} ${name} a best friend.`;
        }

        if (rivalries.some(rivalry => rivalry.kind === "mentor_praise")) {
            description += ` ${cat.name} ${past ? "competed" : "competes"} with ${name} for ${CatPronouns.get(cat).possessive} mentor's praise.`;
        }
        if (rivalries.some(rivalry => rivalry.kind === "shared_crush")) {
            description += ` ${cat.name} ${past ? "saw" : "sees"} ${name} as a romantic rival over a shared crush.`;
        }
        if (rivalries.some(rivalry => rivalry.kind === "patrol_spot")) {
            description += ` ${cat.name} ${past ? "wanted" : "wants"} to prove ${CatPronouns.get(cat).reflexive} on patrol after ${name}'s boasting.`;
        }
        if (rivalries.some(rivalry => rivalry.kind === "patrol_lead")) {
            description += ` ${cat.name} ${past ? "competed" : "competes"} with ${name} to lead patrols and earn recognition.`;
        }
        if (rivalries.some(rivalry => rivalry.kind === "former_apprentice")) {
            description += ` ${cat.name}'s competition with ${name} ${past ? "went" : "goes"} back to apprentice training.`;
        }
        if (rivalries.some(rivalry => rivalry.kind === "deputy_appointment")) {
            description += ` ${cat.name} ${past ? "felt" : "feels"} overlooked after ${name} was named deputy.`;
        }
        if (grievance) {
            const reasons = {
                hurtful_rumor: `because ${CatPronouns.get(cat).subject} believed the cat had mocked ${CatPronouns.get(cat).object}`,
                false_rumor: "for spreading a false rumor",
                unfair_accusation: `for accusing ${CatPronouns.get(cat).object} of spoiling a hunt`,
                fresh_kill_dispute: `for calling ${CatPronouns.get(cat).object} out over how fresh-kill was shared`,
                unfair_medicine_den_accusation: "for making an unsupported accusation about a death in the medicine cat's den",
                betrayal_of_care: "for betraying a patient’s trust",
                public_insult: `for insulting ${CatPronouns.get(cat).object} in front of the Clan`,
                patrol_credit: "for taking all the credit for a patrol",
                clan_fight: "because of their fight in camp"
            };
            description += ` ${cat.name} ${past ? "distrusted" : "distrusts"} ${name} ${reasons[grievance.cause]}.`;
        }

        if (knownAdmirer) {
            description += past
                ? ` ${cat.name} knew ${name} had feelings for ${CatPronouns.get(cat).object}.`
                : ` ${cat.name} knows ${name} has feelings for ${CatPronouns.get(cat).object}.`;
        }

        const feelingDescriptions = {
            "strong admiration": past ? `looked up to ${CatPronouns.get(other).object} a great deal` : `looks up to ${CatPronouns.get(other).object} a great deal`,
            "mild admiration": past ? `admired ${CatPronouns.get(other).object}` : `admires ${CatPronouns.get(other).object}`,
            "strong jealousy": past ? `felt very jealous of ${CatPronouns.get(other).object}` : `feels very jealous of ${CatPronouns.get(other).object}`,
            "mild jealousy": past ? `felt a little jealous of ${CatPronouns.get(other).object}` : `feels a little jealous of ${CatPronouns.get(other).object}`
        };
        if (feelingDescriptions[feeling]) {
            description += ` ${cat.name} also ${feelingDescriptions[feeling]}.`;
        }
        return description;
    }

    function profileRelationshipCards(cat, filter) {
        const cards = [];

        for (const other of clanHistoryCats()) {
            if (other.id === cat.id) continue;
            const { mates, bestFriends } = cat.relationships;
            const bond = relationship(cat, other);
            const trust = cat.id === state.playerCatId ? Relationships.trustToward(cat, other) : null;
            const feeling = jealousyAdmirationLabel(jealousyAdmiration(cat, other));
            const formerMate = !other.alive && other.relationships.mates?.includes(cat.id);
            const mate = mates?.includes(other.id) || formerMate;
            const bestFriend = bestFriends?.includes(other.id);
            const rivalries = Relationships.rivalriesWith(cat, other).filter(rivalry =>
                rivalry.kind !== "shared_crush" || rivalry.goalId !== state.playerCatId ||
                (knowsAdmirer(getCat(state.playerCatId), cat.id) && knowsAdmirer(getCat(state.playerCatId), other.id)));
            const grudge = Relationships.grudgeWith(cat, other);
            const visibleGrievances = grudge?.grievances.filter(entry =>
                !entry.privateOwnerId || entry.privateOwnerId === state.playerCatId) ?? [];
            const grievance = visibleGrievances.at(-1);
            const visibleEnmity = grudge?.distrust >= 2 &&
                visibleGrievances.reduce((total, entry) => total + entry.strength, 0) >= 2;
            const crush = visibleCrush(cat, other);
            const knownAdmirer = visibleCrush(other, cat) && knowsAdmirer(cat, other.id);
            const ties = [];
            const categories = new Set();
            const addTie = (category, label) => {
                ties.push(label);
                categories.add(category);
            };

            if (mate) addTie("romance", other.alive ? "Mate" : "Late Mate");
            if (cat.parents?.includes(other.id)) {
                addTie("family", cat.adoptedDay != null ? "Adoptive Parent" : "Parent");
            }
            if (other.parents?.includes(cat.id)) {
                addTie("family", other.adoptedDay != null ? "Adopted Offspring" : "Offspring");
            }
            if (cat.parents?.some(id => other.parents?.includes(id))) {
                const relatedByAdoption = cat.adoptedDay != null || other.adoptedDay != null;
                const littermate = cat.bornDay != null && cat.bornDay === other.bornDay;
                addTie("family", relatedByAdoption ? "Adopted Sibling" : littermate ? "Littermate" : "Sibling");
            }
            if (bestFriend) addTie("friends", "Best Friend");
            if (rivalries.some(rivalry => rivalry.kind !== "shared_crush")) {
                const tone = Relationships.rivalryTone(cat, other);
                addTie("rivals", tone === "friendly" ? "Friendly Rival" : tone === "bitter" ? "Bitter Rival" : "Rival");
            }
            if (rivalries.some(rivalry => rivalry.kind === "shared_crush")) addTie("rivals", "Romantic Rival");
            if (grievance) addTie(visibleEnmity ? "enemies" : "all", visibleEnmity ? "Enemy" : "Grudge");
            if ((cat.mentorId ?? cat.formerMentorId) === other.id) ties.push("Mentor");
            if ((other.mentorId ?? other.formerMentorId) === cat.id) ties.push("Apprentice");
            if (cat.id === state.playerCatId && other.alive && other.rank === "Leader") {
                ties.push(`Respect for leader ${Leadership.respectToward(cat, other)}/100`);
            }
            const denSuspicion = state.playerCatId === cat.id ? ClanIncidents.suspicion(cat, other) : 0;
            if (denSuspicion) ties.push(`Medicine cat's den suspicion ${denSuspicion}/5`);
            if (other.rank === "Prisoner") {
                ties.push(`Under watch · Suspicion ${ClanIncidents.patrolSuspicion(cat, other)}/5`);
            }
            const priority = ties.length ? 1 : 0;

            if (crush) addTie("romance", "Crush");
            if (knownAdmirer) addTie("romance", "Known admirer");
            if (bond >= 25) categories.add("friends");

            if (!other.alive && !categories.has("family") && !ties.length) continue;
            if (!ties.length && bond === 0 && feeling === "neutral" && (trust === null || trust === 50)) continue;
            if (filter !== "all" && !categories.has(filter)) continue;
            const description = describeRelationship(cat, other, bond, feeling, {
                mate, bestFriend, rivalries, grievance, crush, knownAdmirer
            });
            cards.push({ other, bond, trust, description, ties, priority });
        }

        cards.sort((a, b) => b.priority - a.priority ||
            Math.abs(b.bond) - Math.abs(a.bond) || a.other.name.localeCompare(b.other.name));

        return cards;
    }

    function profileRelationshipsHtml(cat) {
        const filters = ["All", "Family", "Friends", "Romance", "Rivals", "Enemies"];
        const cards = profileRelationshipCards(cat, profileView.filter);
        return `<div class="profile-controls" role="group" aria-label="Filter relationships">
            ${filters.map(label => profileControl("filter", label.toLowerCase(), label, profileView.filter)).join("")}
        </div>
        <div class="profile-card-list">
            ${cards.map(({ other, bond, trust, description, ties }) => `
                <article class="profile-card profile-relationship">
                    <div class="profile-relationship-heading">
                        ${profilePortraitHtml(other)}
                        <div class="profile-relationship-name">
                            <h4>${escapeHtml(other.name)}${other.alive ? "" : " <small>· Deceased</small>"}</h4>
                            ${ties.length ? `<div class="tag-row">${ties.map(tie => `<span class="tag">${escapeHtml(tie)}</span>`).join("")}</div>` : ""}
                        </div>
                        <dl class="profile-relationship-scores">
                            <div><dt>Bond</dt><dd>${signedBond(bond)}</dd></div>
                            ${trust === null ? "" : `<div><dt>Trust</dt><dd>${trust}/100</dd></div>`}
                        </dl>
                    </div>
                    <p>${escapeHtml(description)}</p>
                    <button type="button" class="button small" data-profile-shared="${escapeHtml(other.id)}"
                        aria-label="View shared memories with ${escapeHtml(other.name)}">View shared memories →</button>
                </article>`).join("") || '<p class="muted">No relationships in this view yet.</p>'}
        </div>`;
    }

    function visibleProfileMemories(cat, shared, catsById = new Map(clanHistoryCats().map(other => [other.id, other]))) {
        return (cat.memories ?? []).filter(memory => {
            if (shared && !memory.participants?.includes(shared.id)) return false;
            if (memory.event !== "developed_crush" && memory.privateOwnerId &&
                memory.privateOwnerId !== state.playerCatId) return false;
            if (memory.event !== "developed_crush") return true;
            // Older saves gave both cats the same private crush memory.
            const ownerId = memory.privateOwnerId ??
                (memory.description?.startsWith(`${cat.name} has started developing feelings`) ? cat.id : null);
            const target = catsById.get(memory.participants?.[0]);
            return ownerId === cat.id && (!target || target.id !== state.playerCatId || knowsAdmirer(target, cat.id));
        }).reverse().sort((a, b) => (b.day ?? 0) - (a.day ?? 0));
    }

    function profileMemoryTitle(memory) {
        if (memory.event === "starclan_dream") return "StarClan dream";
        if (["deathberry_nightmare", "patrol_conflict_nightmare"].includes(memory.event)) return "Nightmare";
        return prettyTrait((memory.event || "Memory").replaceAll("_", " "));
    }

    function profileMemoriesHtml(cat) {
        const catsById = new Map(clanHistoryCats().map(other => [other.id, other]));
        for (const exile of state.exiledCats) catsById.set(exile.cat.id, exile.cat);
        const shared = catsById.get(profileView.shared);
        const memories = visibleProfileMemories(cat, shared, catsById);

        function timeline(entries, defining = false) {
            return `<ol class="profile-card-list memory-timeline${defining ? " memory-timeline-defining" : ""}">${entries.map(memory => {
                const participants = (memory.participants ?? [])
                    .map(id => catsById.get(id)?.name)
                    .filter(Boolean);
                const description = memory.description?.includes("{") ? "" : memory.description;
                const fightContext = memory.privateFightReason?.ownerId === state.playerCatId
                    ? memory.privateFightReason?.text
                    : memory.event === "clan_fight" && !memory.fightOpeningRecorded ? "Cause unknown." : "";
                return `<li class="profile-card">
                    ${memory.day == null ? "" : `<div class="muted">Day ${escapeHtml(memory.day)}</div>`}
                    <h4>${escapeHtml(profileMemoryTitle(memory))}</h4>
                    ${description ? `<p>${escapeHtml(description)}</p>` : ""}
                    ${fightContext ? `<p>${escapeHtml(fightContext)}</p>` : ""}
                    ${participants.length ? `<p class="muted">With ${escapeHtml(participants.join(", "))}</p>` : ""}
                </li>`;
            }).join("")}</ol>`;
        }

        const defining = memories.filter(memory => (memory.importance ?? 1) >= 4);
        const otherMemories = memories.filter(memory => {
            const importance = memory.importance ?? 1;
            return importance < 4 && (importance >= 3 || profileView.showAll);
        });
        return `
            ${shared ? `<div class="profile-controls profile-shared-memory">
                ${profilePortraitHtml(shared)}
                <strong>With ${escapeHtml(shared.name)}</strong>
                <button type="button" class="button small" data-profile-shared="">Clear filter</button>
            </div>` : ""}
            ${defining.length ? `<section class="profile-section">
                <h4>Defining memories</h4>${timeline(defining, true)}
            </section>` : ""}
            <section class="profile-section">
                <div class="profile-controls memory-heading">
                    <h4>Timeline</h4>
                    ${memories.some(memory => (memory.importance ?? 1) < 3) ? `
                        <button type="button" class="button small" data-profile-show-all
                            aria-pressed="${profileView.showAll}">${profileView.showAll ? "Hide routine memories" : "Show all"}</button>` : ""}
                </div>
                ${otherMemories.length ? timeline(otherMemories) : `<p class="muted">${defining.length
                    ? "No other memories in this view." : "No important memories in this view yet."}</p>`}
            </section>`;
    }

    const geneNames = {
        B: "Base pigment",
        D: "Dilution",
        L: "Fur length",
        S: "White spotting",
        A: "Tabby/agouti",
        W: "Warm pigment"
    };

    function traitHtml(label, value) {
        return `<div class="trait">
      <div class="trait-label">${escapeHtml(label)}</div>
      <div class="trait-value">${escapeHtml(value)}</div>
    </div>`;
    }

    function meterHtml(label, value) {
        return `<div class="trait-label">${label} · ${Math.round(value)}%</div>
      <div class="meter"><span style="width:${clamp(value, 0, 100)}%"></span></div>`;
    }

    function relationshipLabel(v) {
        return window.Relationships.relationshipLabel(v);
    }

    // Relationship Checkers
    function areBestFriends(a, b) {
        return window.Relationships.areBestFriends(a, b);
    }

    function shareCrushOnSameCat(a, b) {
        if (!a || !b || a.id === b.id) {
            return false;
        }

        const aCrushes = a.relationships.crushes || [];
        const bCrushes = b.relationships.crushes || [];

        return aCrushes.some(id =>
            bCrushes.includes(id) &&
            id !== a.id &&
            id !== b.id
        );
    }


    function canHaveCrush(a, b) {
        return Boolean(
            a &&
            b &&
            a.id !== b.id &&
            a.alive &&
            b.alive &&
            !areCloseRelatives(a, b) &&
            (
                a.age >= 12 && b.age >= 12 ||
                a.age >= 6 && a.age < 12 && a.rank === "Apprentice" &&
                b.age >= 6 && b.age < 12 && b.rank === "Apprentice"
            )
        );
    }

    function canKeepCrush(a, b) {
        if (canHaveCrush(a, b)) return true;
        if (!a || !b || a.id === b.id || !a.alive || !b.alive || areCloseRelatives(a, b)) return false;

        const younger = a.age < b.age ? a : b;
        const older = younger === a ? b : a;
        return younger.rank === "Apprentice" && younger.age >= 6 && younger.age < 12 &&
            older.age >= 12 && older.age - younger.age <= 3;
    }

    const CRUSH_DURATION = 30;
    const MUTUAL_CRUSH_DURATION = 60;
    const MULTIPLE_CRUSH_PERSONALITIES = ["bold", "curious", "playful"];

    function romanceCooldownMoons(cat, reason) {
        const baseMoons = reason === "death" ? 10 : 6;
        const adjustment = MULTIPLE_CRUSH_PERSONALITIES.includes(cat.personality) ? -3 :
            ["loyal", "wary", "stubborn"].includes(cat.personality) ? 3 : 0;
        return baseMoons + adjustment;
    }

    function startRomanceCooldown(cat, reason, day = state.day) {
        const readyDay = day + romanceCooldownMoons(cat, reason) * DAYS_PER_MOON;
        cat.romanceReadyDay = Math.max(cat.romanceReadyDay ?? 0, readyDay);
    }

    function endMateTie(cat, mateId, reason, day) {
        const rels = cat.relationships;
        rels.mates = rels.mates.filter(id => id !== mateId);
        if (rels.mateConcerns?.[mateId]) rels.mateConcerns[mateId].pending = null;
        startRomanceCooldown(cat, reason, day);
    }

    function romanceWait(cat) {
        return Math.max(0, (cat.romanceReadyDay ?? 0) - state.day);
    }

    function crushLimit(cat) {
        return MULTIPLE_CRUSH_PERSONALITIES.includes(cat.personality) ? 2 : 1;
    }

    function canStartCrush(cat, target) {
        return canHaveCrush(cat, target) &&
            !romanceWait(cat) &&
            !cat.relationships.mates.includes(target.id) &&
            !cat.relationships.crushes.includes(target.id) &&
            cat.relationships.crushes.length < crushLimit(cat);
    }

    function updateCrushEligibility() {
        const cats = livingCats();
        const updates = cats.map(cat => {
            const rels = cat.relationships;
            const startDays = rels.crushStartDays || {};
            const activityDays = rels.crushActivityDays || {};
            const validCrushes = [...new Set(rels.crushes)]
                .map(getCat)
                .filter(target => canKeepCrush(cat, target) && !rels.mates.includes(target.id))
                .filter(target => {
                    const reciprocalActive = target.relationships.crushActivityDays?.[cat.id] ??
                        target.relationships.crushStartDays?.[cat.id] ?? state.day;
                    const mutual = target.relationships.crushes.includes(cat.id) &&
                        !target.relationships.mates.includes(cat.id) && canKeepCrush(target, cat) &&
                        state.day - reciprocalActive < MUTUAL_CRUSH_DURATION;
                    const lastActive = activityDays[target.id] ?? startDays[target.id] ?? state.day;
                    return state.day - lastActive < (mutual ? MUTUAL_CRUSH_DURATION : CRUSH_DURATION);
                })
                .sort((a, b) => relationship(cat, b) - relationship(cat, a))
                .slice(0, crushLimit(cat)).map(target => target.id);
            return { cat, validCrushes, startDays, activityDays };
        });
        for (const { cat, validCrushes, startDays, activityDays } of updates) {
            const rels = cat.relationships;
            rels.crushes = validCrushes;
            rels.crushStartDays = Object.fromEntries(validCrushes.map(id => [id, startDays[id] ?? state.day]));
            rels.crushActivityDays = Object.fromEntries(validCrushes.map(id => [id, activityDays[id] ?? rels.crushStartDays[id]]));

            for (const id of Object.keys(rels.secretPartners || {})) {
                const target = getCat(id);
                if (target && areCloseRelatives(cat, target)) delete rels.secretPartners[id];
            }
            for (const [id, concern] of Object.entries(rels.mateConcerns || {})) {
                if (!concern.pending) continue;
                const mate = getCat(id);
                const target = state.cats.find(candidate => candidate.id === concern.pending.targetId);
                if (mate && target && areCloseRelatives(mate, target)) concern.pending = null;
            }
        }
        Relationships.refreshRivalries(cats, clanHistoryCats(), state.day);
    }

    function clearCrush(cat, target) {
        const rels = cat.relationships;
        if (!rels.crushes.includes(target.id)) return;
        rels.crushes = rels.crushes.filter(id => id !== target.id);
        if (rels.crushStartDays) delete rels.crushStartDays[target.id];
        if (rels.crushActivityDays) delete rels.crushActivityDays[target.id];

        Relationships.refreshRivalries(livingCats(), clanHistoryCats(), state.day);
    }

    function clearOutsideTie(cat, targetId) {
        const target = getCat(targetId);
        if (target) clearCrush(cat, target);
        if (cat.relationships.secretPartners) delete cat.relationships.secretPartners[targetId];
        if (target?.relationships.secretPartners) delete target.relationships.secretPartners[cat.id];
    }

    function canBecomeMates(a, b) {
        return Boolean(
            a &&
            b &&
            a.id !== b.id &&
            a.alive &&
            b.alive &&
            a.age >= 12 &&
            b.age >= 12 &&
            !areCloseRelatives(a, b) &&
            (a.relationships.mates.includes(b.id) || !romanceWait(a)) &&
            (b.relationships.mates.includes(a.id) || !romanceWait(b)) &&
            (!a.relationships.mates.length ||
                a.relationships.mates.includes(b.id)) &&
            (!b.relationships.mates.length ||
                b.relationships.mates.includes(a.id))
        );
    }


    function canBecomeNaturalMates(a, b) {
        return Boolean(
            canBecomeMates(a, b) &&
            (
                a.relationships.crushes.includes(b.id) ||
                b.relationships.crushes.includes(a.id)
            ) &&
            relationship(a, b) >= 40 &&
            relationship(b, a) >= 40
        );
    }

    function refreshCrush(cat, target) {
        if (cat.relationships.crushes.includes(target.id)) {
            (cat.relationships.crushActivityDays ??= {})[target.id] = state.day;
        }
    }

    function refreshMutualCrush(a, b) {
        if (!a.relationships.crushes.includes(b.id) || !b.relationships.crushes.includes(a.id)) return;
        refreshCrush(a, b);
        refreshCrush(b, a);
    }

    function addCrush(a, b) {
        if (!canStartCrush(a, b)) return false;
        a.relationships.crushes.push(b.id);
        a.relationships.crushStartDays ??= {};
        a.relationships.crushStartDays[b.id] = state.day;
        refreshCrush(a, b);
        return true;
    }

    function tryDevelopCrush(cat, other, chanceMultiplier = 1) {
        const attraction = other.sex === "male" ? cat.attractionToMales : cat.attractionToFemales;
        const crushChance = (0.02 + (attraction / 100) * 0.03) * chanceMultiplier;
        if (!canStartCrush(cat, other) || attraction <= 0 || relationship(cat, other) < 25 ||
            cat.relationships.mates.length ||
            !chance(crushChance) || !addCrush(cat, other)) {
            return "";
        }

        const text = `${cat.name} has started developing feelings for ${other.name}.`;
        logEvent("romance", text);
        recordCatEvent("developed_crush", [cat, other], {
            importance: 3,
            privateOwnerId: cat.id,
            description: text
        });
        return text;
    }

    function updateBestFriendship(a, b) {
        return window.Relationships.updateBestFriendship(a, b);
    }


    // find all cats who have an actual crush on another cat
    function getConfessionCandidates() {
        const cats = livingCats();

        return cats.flatMap(confessor => {
            if (
                confessor.age < 12 ||
                !Array.isArray(confessor.relationships?.crushes)
            ) {
                return [];
            }

            return confessor.relationships.crushes
                .map(targetId => cats.find(cat => cat.id === targetId))
                .filter(target =>
                    target &&
                    target.id !== confessor.id &&
                    target.age >= 12
                )
                .map(target => ({
                    confessor,
                    target
                }));
        });
    }

    // randomly select a potential confession pair
    function pickConfessionPair() {
        const candidates = getConfessionCandidates();

        if (candidates.length === 0) return null;

        return candidates[
            Math.floor(Math.random() * candidates.length)
        ];
    }

    function gamete(alleles) {
        return pick(alleles);
    }

    function inheritGenes(a, b) {
        const genes = {};

        Object.keys(a.genes).forEach(k => {
            genes[k] = [gamete(a.genes[k]), gamete(b.genes[k])];
        });

        return genes;
    }


    function inheritEyeColor(a, b, eyeKey) {
        const parentAColor = a[eyeKey];
        const parentBColor = b[eyeKey];

        const availableColors = [parentAColor, parentBColor]
            .filter(color => typeof color === "string" && color.length > 0);

        if (availableColors.length === 0) {
            return pick(["blue", "green", "amber", "gold", "copper"]);
        }

        return pick(availableColors);
    }

    function expectedRecessive(a, b, locus, recessive) {
        const prob = (alleles, allele) =>
            alleles.filter(x => x === allele).length / 2;

        const pa = prob(a.genes[locus], recessive);
        const pb = prob(b.genes[locus], recessive);

        return `${Math.round(pa * pb * 100)}%`;
    }

    function renderBreeding() {
        const cats = livingCats();
        const adults = cats.filter(c =>
            c.age >= 12 && !["Kit", "Apprentice"].includes(c.rank)
        );

        const aSel = $("parentA");
        const bSel = $("parentB");

        const oldA = aSel.value;
        const oldB = bSel.value;

        const options = adults.map(c =>
            `<option value="${c.id}">${escapeHtml(c.name)} (${c.sex}, ${geneDescription(c)})</option>`
        ).join("");

        aSel.innerHTML = options || `<option value="">No eligible adults</option>`;
        bSel.innerHTML = options || `<option value="">No eligible adults</option>`;

        if (adults.some(c => c.id === oldA)) {
            aSel.value = oldA;
        } else if (adults.some(c => c.id === state.playerCatId)) {
            aSel.value = state.playerCatId;
        }

        if (adults.some(c => c.id === oldB)) {
            bSel.value = oldB;
        } else {
            bSel.value = adults.find(c => c.id !== aSel.value)?.id || aSel.value;
        }

        updateBreedingPreview();
        renderFamilyPlanning();
        renderAdoptions(cats);

        const pregnancyNotes = cats.filter(cat => cat.pregnancy).map(cat =>
            `<div class="event-item">
          <span class="event-dot"></span>
          <div>
            <strong>${escapeHtml(cat.name)}</strong> is expecting kits.
            <small>Due on Day ${escapeHtml(cat.pregnancy.dueDay)}</small>
          </div>
        </div>`
        ).join("");

        const historyCats = clanHistoryCats();
        const litters = historyCats.filter(c => c.parents.length)
            .sort((a, b) => (a.adoptedDay ?? a.bornDay ?? 0) - (b.adoptedDay ?? b.bornDay ?? 0));

        const birthNotes = litters.length
            ? litters.slice(-8).reverse().map(c =>
                `<div class="event-item">
          <span class="event-dot"></span>
          <div>
            <strong>${escapeHtml(c.name)}</strong> ${c.adoptedDay != null ? "was adopted." : "joined the clan."}
            <small>
              ${c.adoptedDay != null ? "Adoptive parents" : "Parents"}: ${c.parents.map(id =>
                    historyCats.find(x => x.id === id)?.name || "unknown"
                ).map(escapeHtml).join(" + ")}
              · ${geneDescription(c)}
            </small>
          </div>
        </div>`
            ).join("")
            : `<p class="empty-state">No births or adoptions yet.</p>`;
        $("familyNotes").innerHTML = pregnancyNotes + birthNotes;
    }

    function availableFertilityHealer(cat) {
        if (!ClanAdoptions.canParent(cat)) return null;
        const healers = livingCats().filter(healer => healer.rank === "Medicine Cat" &&
            !healer.quarantined && healer.health >= 35 && healer.energy >= 20);
        return healers.find(healer => healer !== cat) ?? healers.find(healer => healer === cat);
    }

    function fertilityFindingText(finding) {
        return finding === "infertile" ? "You cannot conceive biological kits. Adoption remains an option."
            : "No fertility barrier was found. Conception can still take time.";
    }

    function renderFamilyPlanning() {
        const panel = $("familyPlanning");
        const cat = playerCat();
        if (!cat || cat.age < 12 || ["Kit", "Apprentice"].includes(cat.rank)) {
            panel.replaceChildren();
            return;
        }
        const finding = FamilyPlanning.knownFinding(cat, cat);
        const healer = availableFertilityHealer(cat);
        const mates = livingCats().filter(mate => ClanAdoptions.areMates(cat, mate) &&
            !mate.quarantined && Relationships.trustToward(cat, mate) >= 50 &&
            !FamilyPlanning.knownFinding(cat, mate));
        panel.innerHTML = `<h4>Private family planning</h4>
            ${finding ? `<p>${fertilityFindingText(finding)}</p>` :
                `<p>${cat.unsuccessfulConceptions >= 2
                    ? "After several attempts, you can ask a medicine cat about fertility."
                    : "You can discuss fertility privately with a medicine cat."}</p>
                 <button type="button" class="button small" data-family-planning="assess"${healer ? "" : " disabled"}>
                    ${healer === cat ? "Check fertility privately" : "Ask for an assessment"}
                 </button>
                 ${healer ? "" : '<p class="family-assessment-notice">No medicine cat is available for a private assessment.</p>'}`}
            ${finding && !cat.quarantined ? mates.map(mate =>
                `<button type="button" class="button small" data-family-planning="disclose" data-mate="${escapeHtml(mate.id)}">
                    Share finding with ${escapeHtml(mate.name)}
                </button>`).join("") : ""}
            <p><label for="familyPreference">Plans for kits</label>
            <select id="familyPreference">
                <option value=""${!cat.familyPreference ? " selected" : ""}>Undecided</option>
                <option value="want_kits"${cat.familyPreference === "want_kits" ? " selected" : ""}>Hope to raise kits</option>
                <option value="no_kits"${cat.familyPreference === "no_kits" ? " selected" : ""}>Prefer not to raise kits</option>
            </select></p>`;
    }

    function handleFamilyPlanning(action, mateId) {
        const cat = playerCat();
        if (!ClanAdoptions.canParent(cat) || !$("questCard").hidden) return;
        let message;
        if (action === "assess" && !FamilyPlanning.knownFinding(cat, cat)) {
            const healer = availableFertilityHealer(cat);
            if (!healer) return;
            message = fertilityFindingText(FamilyPlanning.assess(cat, healer));
        } else if (action === "disclose") {
            const mate = getCat(mateId);
            if (!mate || mate.quarantined || !FamilyPlanning.disclose(cat, mate)) return;
            message = `You shared your fertility finding privately with ${mate.name}.`;
        }
        if (!message) return;
        saveGame(false);
        render();
        showNotice(message);
    }

    function renderAdoptions(cats) {
        const panel = $("adoptionPanel");
        const adopter = playerCat();
        const kits = cats.filter(ClanAdoptions.canBeAdopted);
        const mates = cats.filter(cat => adopter && ClanAdoptions.canParent(cat) &&
            ClanAdoptions.areMates(adopter, cat));
        const eligible = ClanAdoptions.canParent(adopter);
        const rescue = eligible && kits.some(kit => ClanAdoptions.rescuerId(kit) === adopter.id);
        const previousKit = $("adoptionKit")?.value;
        const previousMate = $("adoptionMate")?.value;
        panel.innerHTML = `<h4>Adopt a kit</h4>${!kits.length ? '<p class="fine-print">There are no abandoned kits waiting for a family.</p>' :
            !eligible || !mates.length && !rescue ? '<p class="fine-print">Eligible adults can discuss adoption with a mate or adopt a kit they rescued.</p>' : `
            <label class="field-label" for="adoptionKit">Kit to adopt</label>
            <select id="adoptionKit" class="wide-select">${kits.map(kit =>
                `<option value="${escapeHtml(kit.id)}">${escapeHtml(kit.name)}</option>`).join("")}</select>
            ${mates.length ? `<label class="field-label" for="adoptionMate">Discuss with</label>
            <select id="adoptionMate" class="wide-select">${mates.map(cat =>
                `<option value="${escapeHtml(cat.id)}">${escapeHtml(cat.name)}</option>`).join("")}</select>` : ""}
            <div class="action-row">
                ${mates.length ? '<button type="button" class="button primary small" id="discussAdoption">Discuss adoption</button>' : ""}
                ${rescue ? '<button type="button" class="button primary small" id="adoptRescuedKit">Adopt as rescuer</button>' : ""}
            </div>`}`;
        if ($("adoptionKit") && kits.some(kit => kit.id === previousKit)) $("adoptionKit").value = previousKit;
        if ($("adoptionMate") && mates.some(cat => cat.id === previousMate)) $("adoptionMate").value = previousMate;
        updateAdoptionActions();
    }

    function updateAdoptionActions() {
        const rescue = $("adoptRescuedKit");
        if (rescue) rescue.disabled = ClanAdoptions.rescuerId(getCat($("adoptionKit").value)) !== state.playerCatId;
    }

    function adoptKit(kit, parents) {
        if (!ClanAdoptions.canBeAdopted(kit) || !parents.every(ClanAdoptions.canParent)) return;
        if (parents.length === 1 ? ClanAdoptions.rescuerId(kit) !== parents[0].id :
            !ClanAdoptions.areMates(...parents)) return;
        kit.parents = parents.map(cat => cat.id);
        kit.adoptedDay = state.day;
        delete kit.adoptionTalks;
        for (const cat of parents) {
            delete cat.familyGoalDay;
            Relationships.setRelationship(cat, kit, Math.max(35, relationship(cat, kit)), Math.max(35, relationship(kit, cat)));
        }
        for (const sibling of livingCats().filter(cat => cat !== kit && cat.parents?.some(id => kit.parents.includes(id)))) {
            Relationships.setRelationship(sibling, kit, Math.max(15, relationship(sibling, kit)), Math.max(15, relationship(kit, sibling)));
        }
        updateQueenRanks();
        const names = new Intl.ListFormat("en").format(parents.map(cat => cat.name));
        const description = `${names} adopted ${kit.name} from the Clan nursery.`;
        kit.notes.push(description);
        recordCatEvent("kit_adoption", [kit, ...parents], { description, importance: 4, logToChronicle: true });
        return description;
    }

    function discussAdoption(asRescuer) {
        const adopter = playerCat();
        const kit = getCat($("adoptionKit")?.value);
        const mate = getCat($("adoptionMate")?.value);
        if (!$("questCard").hidden || !ClanAdoptions.canBeAdopted(kit) || !ClanAdoptions.canParent(adopter)) return;
        if (asRescuer) {
            const description = adoptKit(kit, [adopter]);
            if (description) {
                saveGame(false);
                render();
                showNotice(description);
            }
            return;
        }
        if (!ClanAdoptions.canParent(mate) || !ClanAdoptions.areMates(adopter, mate)) return;
        if (!ClanAdoptions.readyToDiscuss(kit, adopter, mate, state.day)) {
            showNotice(`${mate.name} needs more time before talking about adopting ${kit.name} again.`);
            return;
        }
        StoryEvents.showStoryEvent({
            title: "A Place in the Nursery",
            description: `${kit.name} is waiting for a family. ${adopter.name} sits down with ${mate.name} to talk about raising a kit together.`,
            decisionMaker: "adopter",
            choices: [{ id: "ask", text: `Ask ${mate.name} about adopting ${kit.name}` },
                { id: "wait", text: "Leave it for another day" }]
        }, { adopter, mate }, choice => {
            if (choice.id === "ask") {
                const cats = livingCats();
                const scarce = state.prey < expectedMeals(cats);
                if (mate.familyPreference !== "no_kits" && chance(ClanAdoptions.willingness(mate, adopter, kit, cats, scarce))) {
                    const result = adoptKit(kit, [adopter, mate]);
                    if (result) showNotice(`${mate.name} agreed. ${result}`);
                } else {
                    ClanAdoptions.recordDecline(kit, adopter, mate, state.day);
                    const reason = scarce ? "with prey running low" : mate.personality === "ambitious" ?
                        "while focusing on Clan duties" : mate.personality === "wary" ?
                            "before getting to know the kit better" : "just yet";
                    const description = `${mate.name} said ${CatPronouns.get(mate).subject} couldn't commit to adoption ${reason}.`;
                    recordCatEvent("adoption_discussion", [adopter, mate], { description, importance: 3 });
                    showNotice(description);
                }
            }
            switchView("breeding");
            saveGame(false);
            render();
        });
    }

    function runNpcAdoptions(cats) {
        const kits = cats.filter(ClanAdoptions.canBeAdopted);
        if (!kits.length || !chance(.24)) return;
        const kit = pick(kits);
        const adults = cats.filter(cat => cat.id !== state.playerCatId && cat.familyPreference !== "no_kits" &&
            ClanAdoptions.canParent(cat));
        const scarce = state.prey < expectedMeals(cats);
        const willing = (cat, mate) => chance(ClanAdoptions.willingness(cat, mate, kit, cats, scarce));
        const pairs = adults.flatMap((cat, index) => adults.slice(index + 1)
            .filter(mate => ClanAdoptions.areMates(cat, mate) && ClanAdoptions.readyToDiscuss(kit, cat, mate, state.day))
            .map(mate => [cat, mate]));
        if (pairs.length) {
            const interested = pairs.filter(pair => pair.every(cat => cat.familyGoalDay != null));
            const [a, b] = pick(interested.length ? interested : pairs);
            if (willing(a, b) && willing(b, a)) {
                adoptKit(kit, [a, b]);
                return;
            }
            ClanAdoptions.recordDecline(kit, a, b, state.day);
        }
        const rescuer = adults.find(cat => cat.id === ClanAdoptions.rescuerId(kit));
        if (rescuer && willing(rescuer, null)) adoptKit(kit, [rescuer]);
    }

    function updateBreedingPreview() {
        const a = getCat($("parentA").value);
        const b = getCat($("parentB").value);
        const eligibility = canHaveLitter(a, b);
        $("breedBtn").disabled = !eligibility.allowed;

        if (!a || !b) {
            $("breedingPreview").innerHTML =
                `<p class="muted">You need two adult cats to breed.</p>`;
            return;
        }

        if (a.id === b.id) {
            $("breedingPreview").innerHTML = `<p>Please choose two different cats.</p>`;
            return;
        }

        const knownBarrier = FamilyPlanning.knownBarrier(a, b, playerCat());
        if (knownBarrier) $("breedBtn").disabled = true;
        const fertilityChance = Math.round(a.fertility * b.fertility / 100);

        $("breedingPreview").innerHTML = `
      <div class="preview-title">Inheritance preview</div>
      <p>${escapeHtml(a.name)} (${geneDescription(a)}) × ${escapeHtml(b.name)} (${geneDescription(b)})</p>
      <div class="gene-line"><span>Long fur (l/l)</span><span>${expectedRecessive(a, b, "L", "l")} chance</span></div>
      <div class="gene-line"><span>Chocolate base (b/b)</span><span>${expectedRecessive(a, b, "B", "b")} chance</span></div>
      <div class="gene-line"><span>Dilution (d/d)</span><span>${expectedRecessive(a, b, "D", "d")} chance</span></div>
      <div class="gene-line"><span>High white (S/S)</span><span>${expectedRecessive(a, b, "S", "S")} chance</span></div>
      <p class="fine-print">${escapeHtml(eligibility.reason || (knownBarrier ? "A known fertility finding prevents this pairing from conceiving." :
            `Estimated chance of pregnancy per attempt: ${fertilityChance}%.`))}</p>`;
    }

    function areCloseRelatives(a, b) {
        const parentsA = a.parents || [];
        const parentsB = b.parents || [];
        return parentsA.includes(b.id) || parentsB.includes(a.id) ||
            parentsA.some(id => parentsB.includes(id));
    }

    function canHaveLitter(a, b) {
        if (!a || !b || !a.alive || !b.alive || a.id === b.id || a.age < 12 || b.age < 12) {
            return { allowed: false, reason: "Choose two different living adults who are at least 12 moons old." };
        }
        if (a.rank === "Prisoner" || b.rank === "Prisoner") return { allowed: false, reason: "A cat confined to camp cannot try for a litter." };
        if (a.sex === b.sex) {
            return { allowed: false, reason: "A litter requires one male and one female parent." };
        }
        if (areCloseRelatives(a, b)) {
            return { allowed: false, reason: "Parents and their kits, and cats sharing a parent, cannot breed together." };
        }
        const pregnant = a.pregnancy ? a : b.pregnancy ? b : null;
        if (pregnant) {
            return { allowed: false, reason: `${pregnant.name} is already expecting kits on Day ${pregnant.pregnancy.dueDay}.` };
        }
        if (!canBecomeMates(a, b)) {
            const waiting = [a, b].find(cat => !cat.relationships.mates.length && romanceWait(cat));
            if (waiting) {
                const days = romanceWait(waiting);
                const moons = Math.floor(days / DAYS_PER_MOON);
                const remainingDays = days % DAYS_PER_MOON;
                const wait = [
                    moons ? `${moons} ${moons === 1 ? "moon" : "moons"}` : "",
                    remainingDays ? `${remainingDays} ${remainingDays === 1 ? "day" : "days"}` : ""
                ].filter(Boolean).join(" and ");
                return { allowed: false, reason: `${waiting.name} needs ${wait} before taking a new mate.` };
            }
            return { allowed: false, reason: "One of these cats already has another mate." };
        }
        for (const cat of [a, b]) {
            if (cat.health < FAMILY_RULES.minimumHealth) {
                return { allowed: false, reason: `${cat.name} needs at least ${FAMILY_RULES.minimumHealth} health before breeding.` };
            }
            const litterWait = cat.lastLitterDay === null ? 0 :
                FAMILY_RULES.litterCooldown - (state.day - cat.lastLitterDay);
            const attemptWait = cat.lastBreedingAttemptDay === null ? 0 :
                FAMILY_RULES.attemptCooldown - (state.day - cat.lastBreedingAttemptDay);
            const wait = Math.max(litterWait, attemptWait);
            if (wait > 0) {
                return { allowed: false, reason: `${cat.name} can try for kits again in ${wait} days.` };
            }
        }
        return { allowed: true, reason: "" };
    }

    function breedLitter() {
        const a = getCat($("parentA").value);
        const b = getCat($("parentB").value);
        if (FamilyPlanning.knownBarrier(a, b, playerCat())) return;
        const result = attemptLitter(a, b);
        showNotice(result.message);
        render();
    }

    function attemptLitter(a, b) {
        const eligibility = canHaveLitter(a, b);
        if (!eligibility.allowed) return { message: eligibility.reason };

        a.lastBreedingAttemptDay = state.day;
        b.lastBreedingAttemptDay = state.day;
        if (!FamilyPlanning.canConceive(a, b, chance)) {
            for (const cat of [a, b]) cat.unsuccessfulConceptions = Math.min(2, (cat.unsuccessfulConceptions ?? 0) + 1);
            const message = `${a.name} and ${b.name} tried for kits without a pregnancy. They can try again in ${FAMILY_RULES.attemptCooldown} days.`;
            logEvent("family", message);
            saveGame(false);
            return { message };
        }

        delete a.unsuccessfulConceptions;
        delete b.unsuccessfulConceptions;
        if (!a.relationships.mates.includes(b.id)) {
            a.relationships.mates.push(b.id);
        }

        if (!b.relationships.mates.includes(a.id)) {
            b.relationships.mates.push(a.id);
        }

        // Clear crushes between these two cats.
        clearOutsideTie(a, b.id);
        clearCrush(b, a);

        const [mother, otherParent] = a.sex === "female" ? [a, b] : [b, a];
        const { id, name, genes, eyeColor, rightEyeColor } = otherParent;
        const dueDay = state.day + FAMILY_RULES.gestationDays;
        // Keep inheritance data available even if the other parent leaves the history roster.
        mother.pregnancy = { dueDay, otherParent: { id, name, genes, eyeColor, rightEyeColor } };
        updateQueenRanks();
        const message = `${mother.name} is expecting kits with ${name}. The litter is due on Day ${dueDay}.`;
        logEvent("family", message);
        saveGame(false);
        return { message };
    }

    function queenDutyCats(cats) {
        const nursingIds = new Set(cats.filter(cat => cat.age < 6).map(kit => kit.nursingParentId).filter(Boolean));
        return new Set(cats.filter(cat => cat.pregnancy || nursingIds.has(cat.id)));
    }

    function updateQueenRanks() {
        const cats = livingCats();
        const queens = queenDutyCats(cats);
        for (const cat of cats) {
            const needsQueenRank = queens.has(cat);
            if (cat.rank === "Warrior" && needsQueenRank) cat.rank = "Queen";
            else if (cat.rank === "Queen" && !needsQueenRank) cat.rank = "Warrior";
        }
        updateNurseryMentorships(cats, queens);
    }

    function stillbirthRisk(health, season) {
        return .02 + (100 - clamp(health, 0, 100)) * .003 + FAMILY_RULES.stillbirthSeasonRisk[season];
    }

    function deliverPregnancies() {
        for (const mother of livingCats()) {
            if (mother.pregnancy && state.day >= mother.pregnancy.dueDay) deliverLitter(mother);
        }
        updateQueenRanks();
    }

    function deliverLitter(mother) {
        const livingOtherParent = getCat(mother.pregnancy.otherParent.id);
        const otherParent = livingOtherParent ?? mother.pregnancy.otherParent;
        const litterSize = rand(1, 3);
        const risk = stillbirthRisk(mother.health, seasonName());
        let stillborn = 0;
        const kits = [];

        for (let i = 0; i < litterSize; i++) {
            if (chance(risk)) {
                stillborn++;
                continue;
            }
            const genes = inheritGenes(mother, otherParent);

            const eyeColor = inheritEyeColor(mother, otherParent, "eyeColor");
            const rightEyeColor = inheritEyeColor(mother, otherParent, "rightEyeColor");


            const kitten = makeCat({
                age: 0,
                rank: "Kit",
                sex: pick(["female", "male"]),
                genes,
                eyeColor,
                rightEyeColor,
                parents: [mother.id, otherParent.id],
                bornDay: state.day,
                skills: kitSkills(),
                energy: 100,
                hunger: 5,
                health: 100
            });

            kitten.notes.push(`Born to ${mother.name} and ${otherParent.name} in ${seasonName()}.`);
            kitten.nursingParentId = mother.id;

            state.cats.push(kitten);
            kits.push(kitten);

            setRelationship(mother, kitten, 35);
            if (livingOtherParent) setRelationship(livingOtherParent, kitten, 35);

            kits.slice(0, -1).forEach(sib =>
                setRelationship(sib, kitten, rand(15, 35))
            );
        }

        delete mother.pregnancy;
        mother.lastLitterDay = state.day;
        if (livingOtherParent) livingOtherParent.lastLitterDay = state.day;
        state.nextBirthNumber += kits.length;

        const survivors = kits.length ? ` ${kits.map(kit => kit.name).join(", ")} joined the clan.` : "";
        const losses = stillborn === 1 ? " One kit was stillborn."
            : stillborn > 1 ? ` ${stillborn} kits were stillborn.` : "";
        const description = `${mother.name} and ${otherParent.name}'s litter arrived.${survivors}${losses}`;
        logEvent("birth", description);

        for (const [parent, otherId] of [[mother, otherParent.id], [livingOtherParent, mother.id]]) {
            if (parent && kits.length) delete parent.familyGoalDay;
            rememberEvent(parent, kits.length ? "litter_arrived" : "litter_loss", {
                importance: 4,
                participants: [otherId, ...kits.map(kit => kit.id)],
                description
            });
        }
    }

    function updateFamilies() {
        const cats = livingCats();
        for (const cat of cats) {
            if (cat.id === state.playerCatId || (cat.unsuccessfulConceptions ?? 0) < 2 ||
                FamilyPlanning.knownFinding(cat, cat)) continue;
            const healer = availableFertilityHealer(cat);
            if (healer) FamilyPlanning.assess(cat, healer);
        }
        runNpcAdoptions(cats);
        const processedPairs = new Set();
        for (const cat of livingCats()) {
            for (const mateId of cat.relationships.mates) {
                const mate = getCat(mateId);
                if (!mate || cat.id === state.playerCatId || mate.id === state.playerCatId) continue;
                const key = [cat.id, mate.id].sort().join(":");
                if (processedPairs.has(key)) continue;
                processedPairs.add(key);
                if (cat.familyPreference === "no_kits" || mate.familyPreference === "no_kits") continue;
                if (cat.sex === mate.sex && ClanAdoptions.areMates(cat, mate) &&
                    [cat, mate].every(parent => ClanAdoptions.canParent(parent) &&
                        (parent.familyPreference === "want_kits" || ["gentle", "helpful", "patient"].includes(parent.personality))) &&
                    relationship(cat, mate) >= 55 && relationship(mate, cat) >= 55 &&
                    !cats.some(kit => kit.age < 6 && kit.parents?.some(id => id === cat.id || id === mate.id))) {
                    cat.familyGoalDay ??= state.day;
                    mate.familyGoalDay ??= state.day;
                }
                if (canHaveLitter(cat, mate).allowed && !FamilyPlanning.knownBarrier(cat, mate, cat) &&
                    !FamilyPlanning.knownBarrier(cat, mate, mate) && chance(FAMILY_RULES.dailyNpcChance)) {
                    cat.familyGoalDay ??= state.day;
                    mate.familyGoalDay ??= state.day;
                    attemptLitter(cat, mate);
                }
            }
        }

        const nursery = livingCats().filter(cat => cat.age < 6);
        CatConditions.recordContact(nursery, "close", state.day);
        for (const kit of nursery) {
            const parents = (kit.parents || []).map(getCat).filter(Boolean);
            if (!parents.length || !chance(FAMILY_RULES.dailyParentChance)) continue;
            const parent = pick(parents);
            let description = `${parent.name} spent time with ${kit.name} in the nursery.`;
            if (kit.age >= 3) {
                const skills = ["hunting", "stealth", "agility", "curiosity"];
                const teachable = skills.filter(skill =>
                    kit.skills[skill] < 3 && CatConditions.skill(parent, skill) > kit.skills[skill]
                );
                if (teachable.length) {
                    const skill = pick(teachable);
                    kit.skills[skill] += 1;
                    description = `${parent.name} taught ${kit.name} a little about ${skill} through play.`;
                }
            }
            setRelationship(parent, kit, relationship(parent, kit) + 3);
            recordCatEvent("family_time", [parent, kit], { importance: 2, description });
        }
    }

    function activePredatorRisk() {
        if (!state.predatorRisk || state.day >= state.predatorRisk.expiresDay) {
            state.predatorRisk = null;
            return 0;
        }
        return state.predatorRisk.bonus;
    }

    function applyEncounterResult(result, patrol) {
        return applyStoryChoice(result, patrol) || result.outcome;
    }

    function resolveStoryFootprints(patrol, warned) {
        CatConditions.recordContact(patrol, "patrol", state.day);
        const result = window.StoryEvents.resolveFootprintsEncounter(patrol, warned, activePredatorRisk());
        const outcome = applyEncounterResult(result, patrol);
        if (result.successful) strengthenPatrolRelationships(patrol);
        return outcome;
    }

    function resolvePendingFootprints() {
        const due = state.pendingFootprints.filter(encounter => encounter.day <= state.day);
        state.pendingFootprints = state.pendingFootprints.filter(encounter => encounter.day > state.day);

        return due.map(encounter => {
            const patrol = encounter.catIds.map(getCat).filter(cat => cat && !cat.quarantined && !cat.pregnancy);
            const outcome = patrol.length
                ? resolveStoryFootprints(patrol, true)
                : "None of the original patrol cats are available to investigate.";
            logEvent("story", `Strange Footprints — ${outcome}`);
            return outcome;
        });
    }

    function renderTerritory() {
        $("weatherSummary").textContent = ClanWeather.status(state);
        const spell = state.weather?.spell;
        const forecast = spell?.startsDay > state.day;
        const weather = forecast ? spell.id : ClanWeather.active(state);
        $("weatherHeading").textContent = forecast ? "Weather forecast" : "Current weather";
        $("weatherBriefing").dataset.tone = ["thunderstorm", "rain", "snow"].includes(weather) ? "alert" : "calm";

        const patients = [...new Set(CatConditions.patientsNeedingTreatment(livingCats(), state.day)
            .filter(patient => !patient.optionalRemedy).map(patient => patient.cat))];
        const urgent = patients.filter(cat => cat.hunger > 75 &&
            (cat.rank === "Medicine Cat" || (cat.age >= 6 && CatConditions.skill(cat, "hunting") >= 4)));
        const meals = expectedMeals();
        const shortage = Math.max(0, meals - state.prey);
        $("clanReadiness").dataset.tone = shortage || urgent.length ? "alert" : "calm";
        $("readinessStock").textContent = state.prey;
        $("readinessMeals").textContent = `${meals} ${meals === 1 ? "cat needs" : "cats need"} food tonight` +
            (shortage ? ` · ${shortage} ${shortage === 1 ? "portion" : "portions"} short` : "");
        $("readinessTreatment").hidden = !patients.length;
        $("readinessTreatment").textContent = `${patients.length} need treatment · ${ClanHerbs.total(state.herbInventory)} supplies in storage`;
        $("openMedicineDen").hidden = !patients.length;
        $("readinessUrgent").hidden = !urgent.length;
        $("readinessUrgent").textContent = urgent.length
            ? `Feed and treat ${new Intl.ListFormat("en").format(urgent.map(cat => cat.name))} first.` : "";
        const restQueued = state.campRestDay === state.day + 1;
        $("campRestBtn").textContent = restQueued ? "Resume patrols tomorrow" : "Keep patrols in camp tomorrow";
        $("campRestBtn").disabled = !restQueued && !canPlanCampRest();
        const hunter = shortHuntCandidate();
        const candidates = livingCats();
        const player = playerCat();
        $("territoryGrid").innerHTML = (hunter ? `
            <div class="location-card">
                <h3>Short hunt near camp</h3>
                <p>${escapeHtml(hunter.name)} can bring back a small catch for the cats who need it most.</p>
                <span class="location-difficulty">Once per day</span>
                <div class="tag-row">
                    <button type="button" class="button primary" data-short-hunt="weakest">Feed the weakest first</button>
                    <button type="button" class="button primary" data-short-hunt="working">Feed hunters and healers first</button>
                </div>
            </div>` : "") + LOCATIONS.map(loc => {
            const effects = ClanWeather.patrolEffects(state, seasonName(), loc);
            const { patrol, patrolHealer } = planManualPatrol(loc, candidates, player);
            const plan = ClanPatrols.plan(loc, patrol, effects, patrolHealer, canPatrol);
            const roles = plan
                ? `${escapeHtml(plan.goal.lead.name)} (${plan.goal.name}) · ${escapeHtml(plan.safety.lead.name)} (${plan.guide.toLowerCase()}, ${plan.safety.name})`
                : "No patrols available";
            const forecast = plan ? [
                ...(!patrolHealer ? [`${Math.round(plan.goalChance * 100)}% goal chance`] : []),
                `${Math.round(plan.injuryChance * 100)}% route injury risk`,
                ...(hasShelteredHuntFallback(loc, effects, plan.goal) ? ["Fallback catch on a missed hunt"] : []),
                ...(plan.energySaved ? [`${plan.energySaved} energy saved each`] : [])
            ].join(" · ") : "";
            const herbs = patrolHealer ? ClanHerbs.at(loc).map(herb => herb.name).join(", ") : "";
            const routeEffects = [
                effects.energy ? `+${effects.energy} energy cost` : "",
                effects.heatExhaustionRisk ? `${Math.round(effects.heatExhaustionRisk * 100)}% heat exhaustion risk per cat` : "",
                effects.weatherRisk === 2 ? "Dangerous river crossing in the thunderstorm" :
                    effects.weatherRisk ? "Higher risk in heavy rain" : "",
                effects.prey ? `${effects.prey > 0 ? "+" : ""}${effects.prey} prey on success` : ""
            ].filter(Boolean);
            const wildfire = effects.burnedUntil ? `
                <span class="location-hazard">
                    <strong>Wildfire damage through Day ${effects.burnedUntil}</strong>
                    <span>Higher patrol risk and fewer herbs</span>
                </span>` : "";
            return `<button type="button" class="location-card" data-patrol="${loc.id}">
        <span class="location-emoji">${loc.emoji}</span>
        <h3>${loc.name}</h3>
        <p>${loc.desc}</p>
        <span class="location-difficulty">${loc.difficulty} patrol</span>
        <p>${roles}</p>
        ${plan?.approaches.map(approach => `<p>${escapeHtml(approach)}</p>`).join("") ?? ""}
        ${forecast ? `<p class="muted">${forecast}</p>` : ""}
        ${herbs || wildfire || routeEffects.length ? `
            <span class="location-details">
                ${herbs ? `<span><strong>Herbs</strong> ${escapeHtml(herbs)}</span>` : ""}
                ${wildfire}
                ${routeEffects.length ? `
                    <span class="location-modifiers">
                        <strong>Route modifiers</strong>
                        ${routeEffects.map(effect => `<span>${escapeHtml(effect)}</span>`).join("")}
                    </span>` : ""}
            </span>` : ""}
      </button>`;
        }).join("");

        const c = playerCat();

        $("individualModeText").textContent = c
            ? `You are seeing the world through ${c.name}'s eyes (${rankLabel(c)}). ` +
                (c.pregnancy ? `${c.name} stays in camp during patrols while expecting kits.`
                    : CatConditions.duty(c, state.day) === "rest" ? `${c.name} needs rest before taking patrols or practice.`
                    : CatConditions.duty(c, state.day) === "light" ? `${c.name} can practice in camp or accompany a patrol on a clear Pinewood route.`
                    : `Personal actions affect ${CatPronouns.get(c).possessive} skills, energy, wellbeing, and relationships.`)
            : "Choose a living cat in the Clan tab.";
    }

    function needsIsolation(cat) {
        return cat.health < 60 || cat.conditions?.some(condition => condition.stageDay <= state.day);
    }

    function hasGreencough(cat) {
        return CatConditions.isContagious(cat, state.day);
    }

    function medicineApprentice(healer) {
        return livingCats().find(cat => cat.rank === "Apprentice" && cat.mentorId === healer.id);
    }

    function reservedMedicineKit(healer) {
        const kit = getCat(healer.reservedMedicineKitId);
        return kit?.rank === "Kit" ? kit : undefined;
    }

    function hasMedicineApprenticeSlot() {
        const cats = livingCats();
        const apprentices = cats.filter(cat => cat.rank === "Apprentice" && cat.medicineTrack);
        const reservedIds = new Set(cats.filter(cat => cat.rank === "Medicine Cat")
            .map(reservedMedicineKit).filter(Boolean).map(kit => kit.id));
        return apprentices.length + reservedIds.size < MEDICINE_APPRENTICE_LIMIT;
    }

    function medicineKitCandidates() {
        if (!hasMedicineApprenticeSlot()) return [];
        const cats = livingCats();
        const reservedIds = new Set(cats.filter(cat => cat.rank === "Medicine Cat")
            .map(cat => cat.reservedMedicineKitId));
        return cats.filter(cat => cat.rank === "Kit" && cat.age < 6 && !reservedIds.has(cat.id));
    }

    function medicineApprenticeCandidates(allowTransfers = false) {
        const hasSlot = hasMedicineApprenticeSlot();
        return livingCats().filter(cat => {
            if (cat.rank !== "Apprentice" || cat.quarantined || (!allowTransfers && cat.nurseryMentorship) ||
                cat.warriorExam?.promoteDay || cat.medicineExam?.promoteDay) return false;
            const mentor = getCat(cat.mentorId);
            return cat.medicineTrack ? mentor?.rank !== "Medicine Cat" : hasSlot && (allowTransfers || !mentor);
        });
    }

    function canChooseMedicineApprentice(healer) {
        return healer?.rank === "Medicine Cat" && !healer.quarantined && healer.health >= 35 &&
            !queenDutyCats(livingCats()).has(healer) &&
            !medicineApprentice(healer) && !reservedMedicineKit(healer);
    }

    function assignMedicineApprentice(healer, apprentice, announce = true) {
        apprentice.mentorId = healer.id;
        delete apprentice.nurseryMentorship;
        Relationships.refreshRivalries(livingCats(), clanHistoryCats(), state.day);
        apprentice.medicineTrack = true;
        delete apprentice.examPracticeGoal;
        const message = `${healer.name} chose ${apprentice.name} as ${CatPronouns.get(healer).possessive} medicine cat apprentice.`;
        if (announce) logEvent("training", message);
        return message;
    }

    function gatherHerbs(healer, location, { preferred, logGathering = true } = {}) {
        if (healer.lastHerbDay === state.day) {
            return `${healer.name} has already gathered herbs today.`;
        }
        healer.lastHerbDay = state.day;
        const healing = CatConditions.skill(healer, "healing");
        const amount = Math.max(1, rand(1, 3) + Math.min(2, Math.floor(healing / 4)) +
            ClanWeather.herbModifier(state, seasonName(), location));
        const herb = ClanHerbs.gatherable(location, preferred, rand);
        if (!herb) return `${healer.name} found no medicine supplies at ${location.name}.`;
        state.herbInventory[herb.id] = ClanHerbs.count(state.herbInventory, herb) + amount;
        const message = `${healer.name} gathered ${amount} × ${herb.name} at ${location.name}.`;
        if (logGathering) logEvent("herbs", message);
        return message;
    }

    function diagnosePatient(healer, patient, logDiagnosis = true) {
        const visible = (patient.conditions ?? []).filter(condition => condition.stageDay <= state.day);
        const newFindings = visible.filter(condition =>
            condition.diagnosedSeverity !== condition.severity || condition.diagnosedStageDay !== condition.stageDay);
        for (const condition of newFindings) {
            condition.diagnosedSeverity = condition.severity;
            condition.diagnosedStageDay = condition.stageDay;
        }
        healer.diagnosisExperience ??= 0;
        healer.diagnosisExperience += newFindings.length;
        while (healer.diagnosisExperience >= 3 && (healer.skills.healing ?? 0) < 10) {
            healer.diagnosisExperience -= 3;
            healer.skills.healing = (healer.skills.healing ?? 0) + 1;
            logEvent("training", `${healer.name}'s healing skill improved through diagnosis.`);
        }
        if (healer.skills.healing >= 10) healer.diagnosisExperience = 0;
        const findings = CatConditions.describe(patient, state.day).join("; ");
        const setup = SensoryAccess.medicineSetup(healer, patient);
        const message = [setup, `${healer.name} examined ${patient.name}. ${findings || "No active injury or illness found"}.`]
            .filter(Boolean).join(" ");
        if (logDiagnosis && newFindings.length) logEvent("diagnosis", message);
        return message;
    }

    function treatPatient(healer, patient, herb = null) {
        if (!patient || !CatConditions.careActionsLeft(healer, state.day)) return;
        if (herb && (herb.lethal || !patient.canUseHerb)) return;
        const { cat, condition, herbCost } = patient;
        if (herb && ClanHerbs.count(state.herbInventory, herb) < herbCost) {
            return `No ${herb.name.toLowerCase()} left in storage.`;
        }

        diagnosePatient(healer, cat, false);
        const appropriate = !herb || herb.treats.includes(condition.id);
        let outcome;
        if (appropriate) {
            outcome = CatConditions.treat(healer, patient, state.day, !!herb);
            if (!outcome) return;
        } else {
            if (!CatConditions.spendCareAction(healer, state.day)) return;
            condition.lastTreatmentAttemptDay = state.day;
            const delay = Math.min(2, Math.max(0, 4 - (condition.treatmentDelay ?? 0)));
            condition.treatmentDelay = (condition.treatmentDelay ?? 0) + delay;
            if (Number.isFinite(condition.naturalRecoveryDay)) condition.naturalRecoveryDay += delay;
            if (Number.isFinite(condition.recoveryDay)) condition.recoveryDay += delay;
            outcome = delay
                ? `${herb.name} did not help ${cat.name}. Recovery was delayed.`
                : `${herb.name} did not help ${cat.name}.`;
        }
        if (herb) state.herbInventory[herb.id] -= herbCost;
        const storage = herb && ["partial", "absent"].includes(healer.senses?.vision)
            ? `${healer.name} identified the remedy by scent and touch in the fixed herb compartments. ` : "";
        const supply = herb ? ` Used ${herbCost}x ${herb.name}.` : "";
        const message = `${storage}${outcome}${supply}`;
        const review = appropriate ? ClanIncidents.noteCare(healer, cat) : "";
        const report = review ? `${message} ${review}` : message;
        logEvent("treatment", report, { patientId: cat.id, patientName: cat.name, step: "treatment" });
        return report;
    }

    function setQuarantine(patient, isolated) {
        patient.quarantined = isolated;
        const message = isolated ? `${patient.name} is resting in the medicine cat's den.` :
            `${patient.name} left the medicine cat's den.`;
        logEvent("condition", message, isolated ? { patientId: patient.id, patientName: patient.name, step: "admission" } : undefined);
        return message;
    }

    function triagePatient(healer, cats, otherHealers = []) {
        const queue = CatConditions.patientsNeedingTreatment(cats, state.day).filter(patient => !patient.optionalRemedy);
        const first = queue[0];
        if (!first || !otherHealers.some(other => CatConditions.careActionsLeft(other, state.day))) return first;
        return queue.find(patient => patient.urgency === first.urgency &&
            !ClanIncidents.prefersOtherHealer(patient.cat, healer)) ?? first;
    }

    function followTriage(healer, patient) {
        if (!patient) return;
        const herb = patient.dosesNeeded ? ClanHerbs.affordable(state.herbInventory, patient) : null;
        return treatPatient(healer, patient, herb);
    }

    function renderPatientCare(healer, patient) {
        const { cat, condition, optionalRemedy, canUseHerb, urgency, deadline, atRisk, dosesNeeded, dosesGiven } = patient;
        const known = condition.diagnosedSeverity === condition.severity && condition.diagnosedStageDay === condition.stageDay;
        const available = canProvideCare(healer, cat) && CatConditions.careActionsLeft(healer, state.day) > 0;
        const remedies = ClanHerbs.remedies(patient);
        const stocked = ClanHerbs.affordable(state.herbInventory, patient);
        const supplies = ClanHerbs.medicinal.filter(herb => ClanHerbs.count(state.herbInventory, herb) > 0);
        const id = escapeHtml(`herb-${cat.id}-${condition.id}`);
        const careButton = (action, label) => medicineButton(action, label, cat, !available, condition.id);
        const guidance = [
            known && !optionalRemedy && deadline >= state.day && Number.isFinite(deadline) ? `Splint by Day ${deadline}.` : "",
            known && dosesNeeded
                ? `${dosesGiven}/${dosesNeeded} doses given. ${dosesGiven ? "Next" : "First"} dose due today.` : "",
            known && dosesNeeded && !stocked ? "Remedy out of stock. Basic care can buy time." : "",
            known && atRisk ? "May worsen without care today." : "",
            known && optionalRemedy ? "Recovering. A remedy may shorten recovery." : ""
        ].filter(Boolean).join(" ");
        return `<div class="medicine-treatment"${urgency >= 3 ? ' data-tone="alert"' : ""}>
            <div class="medicine-card-heading">
                <strong>${known ? escapeHtml(patient.name) : "Undiagnosed condition"}</strong>
                ${urgency >= 3 ? '<span class="tag medicine-urgent">Urgent</span>' : ""}
            </div>
            ${guidance ? `<p class="muted">${escapeHtml(guidance)}</p>` : ""}
            <div class="action-row medicine-treatment-actions">
                ${optionalRemedy ? "" : careButton("basic-care", known && condition.id === "brokenLeg" ? "Splint leg" : "Basic care")}
                ${known && canUseHerb && supplies.length ? `
                    <div class="medicine-remedy">
                        <label for="${id}">Remedy (1 unit)</label>
                        <select class="wide-select" id="${id}"${available ? "" : " disabled"}>
                            <option value="">Choose a supply</option>
                            ${supplies.map(herb => `<option value="${herb.id}">
                                ${escapeHtml(herb.name)} (${ClanHerbs.count(state.herbInventory, herb)})${remedies.includes(herb) ? " · suitable" : ""}
                            </option>`).join("")}
                        </select>
                    </div>
                    ${careButton("treat", dosesNeeded ? "Give dose" : "Use remedy")}` : ""}
            </div>
        </div>`;
    }

    function canProvideCare(healer, cat) {
        return healer.health >= 35 && healer.energy >= 20 &&
            (healer === cat || CatConditions.duty(healer, state.day) !== "rest");
    }

    function renderTabAlert(id, count, label) {
        const alert = $(id);
        alert.hidden = !count;
        alert.textContent = count || "";
        alert.parentElement.setAttribute("aria-label", label);
    }

    function renderCampAlert(player) {
        let ceremonies = 0;
        let cases = 0;
        if (player && player === currentLeader() && !state.clanExtinct) {
            const { kits, graduates } = leaderCeremonyCandidates();
            ceremonies = kits.length + graduates.length;
            cases = pendingDisciplineCases(player).length;
        }
        const label = ["Camp"];
        if (ceremonies) label.push(`${ceremonies} ${ceremonies === 1 ? "ceremony ready" : "ceremonies ready"}`);
        if (cases) label.push(`${cases} ${cases === 1 ? "discipline case" : "discipline cases"} to hear`);
        renderTabAlert("campAlert", ceremonies + cases, label.join(", "));
    }

    function renderMedicineAlert() {
        const count = new Set(CatConditions.patientsNeedingTreatment(livingCats(), state.day)
            .filter(patient => !patient.optionalRemedy && (patient.urgency >= 3 || patient.dosesNeeded))
            .map(patient => patient.cat)).size;
        renderTabAlert("medicineAlert", count, count
            ? `Medicine Den, ${count} ${count === 1 ? "patient needs" : "patients need"} attention` : "Medicine Den");
    }

    function dutyDescription(cat) {
        const duty = CatConditions.duty(cat, state.day);
        if (cat.quarantined) return "In quarantine";
        if (duty === "rest") return "Rest in camp";
        if (duty === "light") return "Light duty";
        return "Regular activity";
    }

    function patientStatus(cat) {
        const findings = CatConditions.describe(cat, state.day, true);
        if (findings.length) return findings.join(" · ");
        return needsIsolation(cat) ? "Unwell" : "No active illness or injury";
    }

    function medicineButton(action, label, cat, disabled = false, conditionId = "") {
        return `<button type="button" class="button primary" data-medicine-action="${action}"
            data-patient="${escapeHtml(cat.id)}" data-condition="${conditionId}"${disabled ? " disabled" : ""}>${escapeHtml(label)}</button>`;
    }

    function supervisingHealer(apprentice) {
        if (apprentice.rank !== "Apprentice" || !apprentice.medicineTrack ||
            !canProvideCare(apprentice) || apprentice.lastSupervisedCareDay === state.day) return null;
        const mentor = getCat(apprentice.mentorId);
        return mentor?.rank === "Medicine Cat" && canProvideCare(mentor, apprentice) ? mentor : null;
    }

    function acceptsSupervisedCare(patient) {
        return patient.condition.severity === "mild" && !patient.optionalRemedy &&
            !patient.dosesNeeded && !patient.cat.quarantined && !hasGreencough(patient.cat);
    }

    function giveSupervisedCare(apprentice, patient, mentor) {
        if (!patient || !mentor || !acceptsSupervisedCare(patient)) return;
        const treatment = treatPatient(apprentice, patient);
        if (!treatment) return;
        apprentice.lastSupervisedCareDay = state.day;
        return `${mentor.name} supervised. ${treatment}`;
    }

    function canVisitPatient(visitor, patient) {
        return visitor !== patient && visitor.age >= 6 && visitor.rank !== "Prisoner" &&
            CatConditions.duty(visitor, state.day) !== "rest" && visitor.health > 20 &&
            visitor.lastDenVisitDay !== state.day && (needsIsolation(patient) || patient.quarantined);
    }

    function canBringPrey(patient) {
        return patient.hunger > 35 && state.prey > 0 && patient.lastDenMealDay !== state.day;
    }

    function visitPatient(visitor, patient, bringPrey) {
        if (!canVisitPatient(visitor, patient) || (bringPrey && !canBringPrey(patient))) return;
        visitor.lastDenVisitDay = state.day;
        const distance = patient.quarantined || hasGreencough(patient);
        if (bringPrey) {
            state.prey--;
            patient.lastDenMealDay = state.day;
            patient.hunger = Math.max(0, patient.hunger - 30);
        }
        if (!distance) CatConditions.recordContact([visitor, patient], "conversation", state.day);

        const activeCase = patient.conditions?.find(condition => condition.stageDay <= state.day);
        if (activeCase) {
            const supporters = activeCase.denSupporters ??= [];
            if (!supporters.includes(visitor.id)) {
                supporters.push(visitor.id);
                Relationships.setRelationship(patient, visitor, relationship(patient, visitor) + 5, relationship(visitor, patient));
            }
        }
        const message = bringPrey
            ? `${visitor.name} brought prey for ${patient.name}${distance ? " and left it at the medicine cat's den entrance" : ""}.`
            : `${visitor.name} checked in on ${patient.name}${distance ? " from the medicine cat's den entrance" : ""}.`;
        logEvent("condition", message);
        return message;
    }

    function renderMedicineVisitor(den, viewer, patients, treatment) {
        const mentor = supervisingHealer(viewer);
        const apprentice = viewer.rank === "Apprentice" && viewer.medicineTrack;
        const supervised = mentor ? treatment.filter(patient => acceptsSupervisedCare(patient) &&
            canProvideCare(viewer, patient.cat)) : [];
        const otherPatients = patients.filter(cat => cat !== viewer);
        den.innerHTML = `
            <section class="briefing-card">
                <h3 class="briefing-label">Your recovery</h3>
                <p class="briefing-detail"><strong>${escapeHtml(dutyDescription(viewer))}</strong> · ${escapeHtml(patientStatus(viewer))}</p>
            </section>
            <div class="medicine-layout${apprentice ? " medicine-layout--split" : ""}">
            <section class="panel">
            <div class="panel-heading"><h3>Clanmates in care</h3></div>
            <div class="profile-card-list">
            ${otherPatients.map(cat => {
                const available = canVisitPatient(viewer, cat);
                return `<article class="profile-card">
                    <div class="medicine-card-heading">
                        <h4>${escapeHtml(cat.name)}</h4>
                        <span class="tag">${escapeHtml(dutyDescription(cat))}</span>
                    </div>
                    <p class="muted">${escapeHtml(patientStatus(cat))}</p>
                    <div class="action-row">
                        ${medicineButton("visit", "Check in", cat, !available)}
                        ${canBringPrey(cat) ? medicineButton("bring-prey", "Bring prey", cat, !available) : ""}
                    </div>
                </article>`;
            }).join("") || "<p class='medicine-empty muted'>No other clanmates need care today.</p>"}
            </div>
            </section>
            ${apprentice ? `<section class="panel">
                <div class="panel-heading"><h3>Supervised care</h3></div>
                ${mentor ? `<p>${escapeHtml(mentor.name)} can supervise one basic treatment today.</p>` :
                    `<p class="medicine-empty muted">${viewer.lastSupervisedCareDay === state.day ?
                        "You finished supervised care today." : "Supervised care is unavailable right now."}</p>`}
                <div class="action-row">
                ${supervised.map(patient => medicineButton("supervised-care", `Basic care for ${patient.cat.name}`,
                    patient.cat, false, patient.condition.id)).join("") ||
                    (mentor ? "<p class='medicine-empty muted'>No patients need routine treatment.</p>" : "")}
                </div>
            </section>` : ""}
            </div>
        `;
    }

    function renderMedicineDen() {
        const den = $("medicineDen");
        const healer = playerCat();
        if (!healer) {
            den.innerHTML = '<p class="panel medicine-empty muted">No living cat is available.</p>';
            return;
        }

        const cats = livingCats();
        const treatment = CatConditions.patientsNeedingTreatment(cats, state.day);
        const patients = [...new Set([
            ...treatment.map(patient => patient.cat),
            ...cats.filter(cat => needsIsolation(cat) || cat.quarantined)
        ])];
        if (healer.rank !== "Medicine Cat") {
            renderMedicineVisitor(den, healer, patients, treatment);
            return;
        }

        const apprentice = medicineApprentice(healer);
        const reservedKit = reservedMedicineKit(healer);
        const unavailable = !canProvideCare(healer);
        const careLeft = CatConditions.careActionsLeft(healer, state.day);
        const autoPatient = triagePatient(healer, cats.filter(cat => canProvideCare(healer, cat)));
        const review = ClanIncidents.oversight(healer);
        const berries = healer.deathberryCache ?? 0;
        const button = medicineButton;
        const choices = apprentice || reservedKit ? "" : [
            ...medicineKitCandidates().map(cat => button("reserve-kit", `Reserve ${escapeHtml(cat.name)}`, cat, unavailable)),
            ...medicineApprenticeCandidates(true).map(cat => button("apprentice", `Choose ${escapeHtml(cat.name)}`, cat, unavailable))
        ].join("");

        den.innerHTML = `
            <section class="briefing-card medicine-overview">
                <div>
                    <h3 class="briefing-label">Care actions today</h3>
                    <p class="briefing-stock"><strong>${careLeft}</strong> <span>remaining</span></p>
                    <p class="briefing-detail">Basic care uses no herbs.</p>
                </div>
                <div>
                    <p class="briefing-detail"><strong>${escapeHtml(dutyDescription(healer))}</strong> · ${escapeHtml(patientStatus(healer))}</p>
                    <p class="briefing-detail">Healing <strong>${healer.skills.healing ?? 0}/10</strong>
                    ${(healer.skills.healing ?? 0) < 10 ? ` · Diagnostic experience ${healer.diagnosisExperience ?? 0}/3` : ""}</p>
                    ${unavailable ? '<p class="briefing-detail">Rest until you can care for other cats again.</p>' : ""}
                </div>
            </section>
            <div class="medicine-layout medicine-layout--split">
            <section class="panel">
            <div class="panel-heading medicine-card-heading"><h3>Patients</h3>
                ${autoPatient ? button("triage", `Follow triage · ${autoPatient.cat.name}`, autoPatient.cat, !careLeft) : ""}
            </div>
            ${review ? `<p class="medicine-review">Care is under review until day ${review.supervisionUntil}. Ordinary treatment is available.</p>` : ""}
            ${ClanIncidents.pendingConfession(healer) ? `<div class="medicine-review">${button("deathberry-confession", "Speak to Clan leader", healer)}</div>` : ""}
            <div class="profile-card-list">
            ${patients.map(cat => {
                const available = canProvideCare(healer, cat);
                const status = patientStatus(cat);
                const contagious = hasGreencough(cat);
                const requestsAnother = ClanIncidents.prefersOtherHealer(cat, healer);
                return `<article class="profile-card">
                    <div class="medicine-card-heading">
                        <h4>${escapeHtml(cat.name)}</h4>
                        <span class="tag">${escapeHtml(dutyDescription(cat))}</span>
                    </div>
                    <p class="muted">${escapeHtml(status)}</p>
                    ${requestsAnother ? "<p class='muted'>Would prefer another healer if one is available.</p>" : ""}
                    <div class="action-row">
                        ${button("diagnose", "Diagnose", cat, !available)}
                        ${cat.quarantined || contagious ? button(cat.quarantined ? "release" : "quarantine",
                            cat.quarantined ? "Release" : "Isolate", cat, !available) : ""}
                        ${ClanIncidents.canAskWishes(healer, cat) ? button("care-wishes", `Ask what ${cat.name} needs`, cat) : ""}
                        ${ClanIncidents.eligible(healer, cat) ? button("deathberry", "Feed deathberry", cat) : ""}
                    </div>
                    ${treatment.filter(patient => patient.cat === cat).map(patient => renderPatientCare(healer, patient)).join("")}
                </article>`;
            }).join("") || "<p class='medicine-empty muted'>No cats need care today.</p>"}
            </div>
            </section>
            <div class="medicine-side">
            <section class="panel">
                <div class="panel-heading"><h3>Medicine stores</h3></div>
                <ul class="medicine-stores">
                ${ClanHerbs.medicinal.map(herb => {
                    const stock = ClanHerbs.count(state.herbInventory, herb);
                    const purpose = escapeHtml(herb.purpose);
                    return `<li>
                        <details class="medicine-herb">
                            <summary>${escapeHtml(herb.name)}
                                <span class="medicine-herb-preview" aria-hidden="true">${purpose}</span>
                            </summary>
                            <p class="medicine-herb-purpose">${purpose}</p>
                        </details>
                        <strong class="tag"${stock === 0 ? ' data-stock="empty"' : ""}>${stock}</strong>
                    </li>`;
                }).join("")}
                </ul>
                ${berries ? `<p class="medicine-cache">Hidden cache: ${berries} deathberr${berries === 1 ? "y" : "ies"}.</p>` : ""}
            </section>
            <section class="panel">
            <div class="panel-heading"><h3>Apprentice</h3></div>
            ${apprentice ? `<p>${escapeHtml(apprentice.name)} is training with you.</p>` : reservedKit ? `
                <p>You privately chose ${escapeHtml(reservedKit.name)}. The Clan will learn of your choice when the kit turns 6 moons old.</p>
                ${button("cancel-reservation", "Cancel reservation", reservedKit, unavailable)}
            ` : choices ? `
                <p>Reserve a kit privately or choose an apprentice to start training medicine with you now.</p>
                <div class="profile-controls">${choices}</div>
            ` : hasMedicineApprenticeSlot()
                ? "<p>No kits or apprentices are available.</p>"
                : `<p>All ${MEDICINE_APPRENTICE_LIMIT} medicine cat apprentice slots are filled.</p>`}
            </section>
            </div>
            </div>
        `;
    }

    function handleMedicineAction(action, id, conditionId) {
        const healer = playerCat();
        const cat = getCat(id);
        if (!healer || !cat || !$("questCard").hidden) return;

        if (action === "visit" || action === "bring-prey" || action === "supervised-care") {
            let message;
            if (action === "supervised-care") {
                const patient = CatConditions.patientsNeedingTreatment([cat], state.day)
                    .find(candidate => candidate.condition.id === conditionId);
                message = giveSupervisedCare(healer, patient, supervisingHealer(healer));
            } else {
                message = visitPatient(healer, cat, action === "bring-prey");
            }
            if (message) {
                saveGame(false);
                render();
                showNotice(message);
            }
            return;
        }
        if (healer.rank !== "Medicine Cat" || !canProvideCare(healer, cat)) return;

        if (["deathberry", "deathberry-confession", "care-wishes"].includes(action)) {
            if ($("questCard").hidden) {
                if (action === "deathberry") ClanIncidents.openChoice(healer, cat);
                else if (action === "care-wishes") ClanIncidents.askWishes(healer, cat);
                else if (healer === cat) ClanIncidents.confession(healer);
            }
            return;
        }

        let message;
        if (action === "diagnose" && needsIsolation(cat)) {
            message = diagnosePatient(healer, cat);
        } else if (action === "triage") {
            const patients = livingCats().filter(candidate => canProvideCare(healer, candidate));
            message = followTriage(healer, triagePatient(healer, patients));
        } else if (action === "treat" || action === "basic-care") {
            const patient = CatConditions.patientsNeedingTreatment([cat], state.day)
                .find(candidate => candidate.condition.id === conditionId);
            if (action === "basic-care") {
                message = treatPatient(healer, patient);
            } else {
                const herb = ClanHerbs.get($(`herb-${id}-${conditionId}`)?.value);
                message = herb ? treatPatient(healer, patient, herb) : "Choose a remedy first.";
            }
        } else if (action === "quarantine" && !cat.quarantined && hasGreencough(cat)) {
            message = setQuarantine(cat, true);
        } else if (action === "release" && cat.quarantined) {
            message = setQuarantine(cat, false);
        } else if (action === "reserve-kit" && canChooseMedicineApprentice(healer) &&
            medicineKitCandidates().includes(cat)) {
            healer.reservedMedicineKitId = cat.id;
            message = "Kit reserved privately.";
        } else if (action === "cancel-reservation" && reservedMedicineKit(healer) === cat) {
            delete healer.reservedMedicineKitId;
            message = "Apprentice reservation canceled.";
        } else if (action === "apprentice" && canChooseMedicineApprentice(healer) &&
            medicineApprenticeCandidates(true).includes(cat)) {
            message = assignMedicineApprentice(healer, cat);
        }

        if (!message) return;
        saveGame(false);
        render();
        showNotice(message);
    }

    function runMedicineCatDay() {
        const cats = livingCats();
        const healers = cats.filter(cat => cat.rank === "Medicine Cat");
        const canRecruit = healers.length < 3;
        const selectionChance = 0.2 ** Math.max(0, healers.length - 1);
        const busy = new Set();
        for (const cat of cats) {
            if (cat.quarantined && !hasGreencough(cat)) setQuarantine(cat, false);
        }
        ClanIncidents.recordPatientRequests();

        const patientsAvoiding = healer => cats.filter(cat => ClanIncidents.prefersOtherHealer(cat, healer)).length;
        for (const healer of healers.sort((a, b) => patientsAvoiding(a) - patientsAvoiding(b))) {
            if (healer.id === state.playerCatId || healer.health < 35 || healer.energy < 20) continue;
            if (canProvideCare(healer)) {
                for (const cat of cats.filter(cat => !cat.quarantined && hasGreencough(cat))) {
                    setQuarantine(cat, true);
                    busy.add(healer.id);
                }
            }

            const accessible = canProvideCare(healer) ? cats : [healer];
            const others = healers.filter(other => other !== healer && other.id !== state.playerCatId && canProvideCare(other));
            const patient = triagePatient(healer, accessible, others);
            const stock = state.herbInventory;
            const courseRemedies = patient?.dosesNeeded ? ClanHerbs.remedies(patient) : [];
            const dosesLeft = patient ? patient.dosesNeeded - patient.dosesGiven : 0;
            const needed = courseRemedies.length && !courseRemedies.some(herb => ClanHerbs.count(stock, herb) >= dosesLeft)
                ? courseRemedies.sort((a, b) => ClanHerbs.count(stock, b) - ClanHerbs.count(stock, a))[0]
                : ClanHerbs.medicinal.find(herb => ClanHerbs.count(stock, herb) < 3);
            if (CatConditions.duty(healer, state.day) === "full" && !healer.pregnancy &&
                healer.energy >= 30 && needed && healer.lastHerbDay !== state.day) {
                const location = LOCATIONS.find(loc => needed.routes.includes(loc.id));
                gatherHerbs(healer, location, { preferred: needed });
                healer.energy = clamp(healer.energy - 10, 0, 100);
                busy.add(healer.id);
            }

            let nextPatient = patient;
            while (nextPatient && CatConditions.careActionsLeft(healer, state.day)) {
                if (!followTriage(healer, nextPatient)) break;
                busy.add(healer.id);
                nextPatient = triagePatient(healer, accessible, others);
            }

            if (canChooseMedicineApprentice(healer)) {
                const kits = canRecruit ? medicineKitCandidates() : [];
                const candidates = kits.length ? kits : medicineApprenticeCandidates().filter(cat => canRecruit || cat.medicineTrack);
                candidates.sort((a, b) =>
                    (b.skills.healing ?? 0) - (a.skills.healing ?? 0) ||
                    (b.faith ?? 50) - (a.faith ?? 50));
                const candidate = candidates[0];
                if (candidate && (candidate.medicineTrack || selectionChance === 1 || chance(selectionChance))) {
                    if (candidate.rank === "Kit") healer.reservedMedicineKitId = candidate.id;
                    else assignMedicineApprentice(healer, candidate);
                    busy.add(healer.id);
                }
            }
        }
        for (const apprentice of cats.filter(cat => cat.id !== state.playerCatId)) {
            const mentor = supervisingHealer(apprentice);
            if (!mentor || mentor.id === state.playerCatId) continue;
            const patient = CatConditions.patientsNeedingTreatment(cats, state.day).find(acceptsSupervisedCare);
            if (giveSupervisedCare(apprentice, patient, mentor)) busy.add(apprentice.id);
        }
        return busy;
    }

    function scheduleWeatherFlood() {
        const spell = state.weather?.spell;
        const risk = ClanWeather.floodChance(spell);
        if (!risk || spell.floodChecked) return;
        spell.floodChecked = true;
        const day = Math.max(state.day + 1, spell.startsDay + 1);
        if (state.disaster || day > spell.endsDay || !chance(risk)) return;

        state.disaster = { day, weatherStart: spell.startsDay, weatherId: spell.id, warnClan: false };
        logEvent("weather", "The river is rising fast. The low ground around camp may flood.");
    }

    const WILDFIRE_COOLDOWN = 40;

    function canScheduleWildfire() {
        return !state.disaster && state.day - (state.lastWildfireDay ?? -WILDFIRE_COOLDOWN) >= WILDFIRE_COOLDOWN;
    }

    function queueWildfire(day, source) {
        const territory = pick(LOCATIONS.filter(loc => loc.prey[1] > 0));
        state.disaster = { kind: "wildfire", day, source, locationId: territory.id, warnClan: false };
        return state.disaster;
    }

    function scheduleHeatWildfire() {
        const spell = state.weather?.spell;
        if (ClanWeather.active(state) !== "heat" || spell.fireChecked) return;
        spell.fireChecked = true;
        if (!canScheduleWildfire() || !chance(.08)) return;
        queueWildfire(state.day + 1, "heat");
        logEvent("weather", "Smoke is rising beyond the territory. The fire could reach camp by dawn.");
    }

    function resolveMedicineDream(warnClan) {
        const dream = state.medicineDream;
        if (!dream) return;
        state.medicineDream = null;
        // An omen from a save made before weather-driven floods may already promise a flood.
        if (!state.disaster && dream.kind == null && dream.weatherStart == null) {
            state.disaster = { ...dream, warnClan: false };
        }
        const disaster = state.disaster;
        const kind = dream.kind ?? "flood";
        if (disaster && (disaster.kind ?? "flood") === kind && disaster.day === dream.day &&
            disaster.weatherStart === dream.weatherStart) {
            disaster.healerId = dream.healerId;
            disaster.warnClan ||= warnClan;
        }
        const healer = getCat(dream.healerId);
        const response = warnClan
            ? `${healer.name} shared the warning about a coming ${kind}. The Clan could prepare for the danger.`
            : `${healer.name} kept the warning private and prepared for the ${kind} alone.`;
        const message = dream.omen ? `${dream.omen} ${response}` : response;
        rememberEvent(healer, `${kind}_omen`, {
            description: message,
            importance: 4,
            participants: dream.visitorId ? [dream.visitorId] : []
        });
        logEvent("dream", message);
        saveGame(false);
        return message;
    }

    function showMedicineDream() {
        const dream = state.medicineDream;
        if (!dream) return false;
        const healer = getCat(dream.healerId);
        if (!healer) {
            state.medicineDream = null;
            return false;
        }
        if (dream.visitorId && ClanIncidents.isVictimOf(healer.id, dream.visitorId)) {
            delete dream.visitorId;
            dream.omen = medicineOmen(healer, dream.kind);
        }

        if (healer.id !== state.playerCatId) {
            const open = ["gentle", "loyal", "bold"].includes(healer.personality);
            const guarded = ["wary", "proud", "stubborn"].includes(healer.personality);
            const shareChance = .55 + ((healer.faith ?? 50) - 50) / 250 +
                (open ? .25 : 0) - (guarded ? .25 : 0);
            resolveMedicineDream(chance(shareChance));
            return false;
        }

        StoryEvents.showStoryEvent({
            title: dream.kind === "wildfire" ? "A Warning in Ash" : "A Warning in Water",
            description: `${dream.omen ?? `${healer.name} woke with a warning for the clan.`} Will ${healer.name} warn the clan or prepare alone?`,
            decisionMaker: "healer",
            choices: [
                { id: "warn_clan", text: "Warn the clan" },
                { id: "keep_private", text: "Keep the warning private" }
            ]
        }, { healer }, choice => {
            const message = resolveMedicineDream(choice.id === "warn_clan");
            render();
            if (message) showNotice(message);
        });
        return true;
    }

    function medicineOmen(healer, kind, visitor) {
        const vision = kind === "wildfire"
            ? "flaming trees and dark ash falling like snow into the camp clearing"
            : "floodwater bursting through the camp entrance and washing away everything dear";
        return visitor
            ? `${visitor.name} appeared in ${healer.name}'s dream and showed ${CatPronouns.get(healer).object} ${vision}.`
            : `${healer.name} dreamed of ${vision}.`;
    }

    function rollMedicineDream() {
        if (state.day < state.nextDreamDay) return false;
        const pending = state.disaster;
        const canForeseeDisaster = pending && (pending.weatherStart != null || pending.kind === "wildfire") &&
            pending.day > state.day && !pending.omenSeen;
        for (const healer of livingCats().filter(cat => cat.rank === "Medicine Cat")) {
            if (!chance(clamp(healer.faith ?? 50, 0, 100) * (canForeseeDisaster ? .003 : .002))) continue;
            state.nextDreamDay = state.day + 10;
            const visitors = state.starClan.filter(cat => !ClanIncidents.isVictimOf(healer.id, cat.id));
            const visitor = visitors.length ? pick(visitors) : null;
            let threat = canForeseeDisaster && chance(.65) ? pending : null;
            if (!threat && canScheduleWildfire() && chance(.04)) {
                threat = queueWildfire(state.day + rand(2, 3), "dream");
            }
            if (!threat) {
                const signReader = [healer, ...livingCats()].find(cat =>
                    Number.isFinite(cat.moonpoolSignDay) && state.day - cat.moonpoolSignDay <= DAYS_PER_MOON);
                const remembrance = ClanQuirks.remembranceDream(healer, visitor);
                const description = remembrance || (signReader
                    ? `${healer.name} dreamed of three ripples crossing Moonpool Hollow against the wind, just as ${signReader.name} had seen on patrol.`
                    : visitor
                    ? `${visitor.name} visited ${healer.name} in a dream. They sat together and talked beneath the stars until ${healer.name} woke up.`
                    : `${healer.name} dreamed of stars reflected in still water and woke without a clear omen.`);
                if (signReader && !remembrance) delete signReader.moonpoolSignDay;
                if (signReader || visitor) adjustFaith(healer, 1);
                rememberEvent(healer, visitor && (!signReader || remembrance) ? "starclan_dream" : "dream", {
                    description,
                    importance: 3,
                    participants: remembrance ? [visitor.id] : signReader && signReader !== healer ? [signReader.id] :
                        visitor && !signReader ? [visitor.id] : []
                });
                logEvent("dream", description);
                return false;
            }
            const omen = medicineOmen(healer, threat.kind, visitor);
            threat.omenSeen = true;
            threat.omenDreamerId = healer.id;
            state.medicineDream = {
                healerId: healer.id, day: threat.day, kind: threat.kind ?? "flood", weatherStart: threat.weatherStart, omen,
                visitorId: visitor?.id
            };
            if (healer.id !== state.playerCatId) showMedicineDream();
            return true;
        }
        return false;
    }

    function recordDisasterStanding(disaster, casualties) {
        const leader = getCat(disaster.response?.leaderId);
        if (!leader) return "";
        const witnesses = livingCats().filter(cat => cat !== leader && cat.age >= 6 && cat.rank !== "Prisoner");
        if (!witnesses.length) return "";
        const { trust, respect } = Leadership.disasterStanding(casualties);
        for (const cat of witnesses) {
            Relationships.adjustTrust(cat, leader, trust);
            Leadership.adjustRespect(cat, leader, respect);
        }
        return trust > 0
            ? `The survivors gained trust and respect for ${leader.name}'s handling of the disaster.`
            : `The casualties shook the survivors' trust and respect for ${leader.name}.`;
    }

    function confirmDisasterOmen(disaster, report) {
        const dreamer = getCat(disaster.omenDreamerId ?? disaster.healerId);
        if (!dreamer?.alive) return;
        adjustFaith(dreamer, 4);
        report.push(`${dreamer.name} recognized the disaster from the dream. Seeing the warning come true strengthened ${CatPronouns.get(dreamer).possessive} faith in StarClan.`);
    }

    function resolveDisaster() {
        const disaster = state.disaster;
        if (!disaster || disaster.day > state.day) return "";
        const spell = state.weather?.spell;
        if (weatherDisasterAlreadyPlanned(spell)) spell.sceneResolved = true;
        state.disaster = null;
        if (disaster.kind === "wildfire") return resolveWildfire(disaster);

        const report = [disaster.weatherId === "thunderstorm"
            ? "The thunderstorm raged through the night, causing the river to swell. A flood swept through camp before dawn."
            : "Floodwater swept through camp before dawn."];
        const suppliesMoved = disaster.suppliesMoved || (state.floodSuppliesSafeUntil ?? 0) >= state.day;
        const preyLost = suppliesMoved ? 0 : Math.min(state.prey, dailyPreyNeed());
        state.prey -= preyLost;
        if (suppliesMoved) report.push("The prey and bedding were safe on higher ground.");
        else if (preyLost) report.push(`The flood washed away ${preyLost} prey.`);
        const deaths = [];
        let injuries = 0;
        let severeInjuries = 0;
        let lifeLost = false;
        const cats = livingCats();
        const evacuated = disaster.response?.action === "evacuate";
        for (const cat of cats) {
            const prepared = disaster.warnClan || cat.id === disaster.healerId;
            const roll = Math.random();
            const baseDeathRisk = evacuated ? .003 : prepared ? .005 : .025;
            const swimming = clamp(CatConditions.skill(cat, "swimming"), 0, 10);
            const deathRisk = baseDeathRisk * (1 - swimming * .07);
            if (roll < deathRisk) {
                const result = recordDeath(cat, `${cat.name} died in the flood.`, undefined, cats);
                if (result.revived) {
                    lifeLost = true;
                    report.push(result.message);
                }
                else deaths.push(cat.name);
            } else if (roll < (evacuated ? .06 : prepared ? .09 : .30)) {
                injuries++;
                if (roll < baseDeathRisk) {
                    report.push(`${cat.name} was swept into the flood but swam to higher ground.`);
                }
                cat.health = Math.max(1, cat.health - rand(8, 20));
                const brokenLeg = chance(.25);
                if (brokenLeg) severeInjuries++;
                const recorded = CatConditions.add(cat, brokenLeg ? "brokenLeg" : "scrape", state.day,
                    (type, message) => report.push(message));
                if (!recorded) report.push(`${cat.name} was injured while escaping the flood.`);
            }
        }
        if (!deaths.length && !injuries && !lifeLost) {
            report.push("Every cat escaped safely.");
        }
        const standing = recordDisasterStanding(disaster, {
            deaths: deaths.length, injuries, severeInjuries, livesLost: Number(lifeLost)
        });
        if (standing) report.push(standing);
        confirmDisasterOmen(disaster, report);
        const summary = report.join(" ");
        logEvent("disaster", summary);
        return deaths.length ? `${summary} ${new Intl.ListFormat("en").format(deaths)} died in the flood.` : summary;
    }

    function resolveWildfire(disaster) {
        state.lastWildfireDay = state.day;
        const territory = LOCATIONS.find(loc => loc.id === disaster.locationId);
        const burnedUntil = state.day + 6;
        (state.burnedTerritories ??= {})[territory.id] = burnedUntil;

        const preyLost = Math.ceil(state.prey * (disaster.suppliesMoved ? .12 : .40));
        const herbsLost = ClanHerbs.lose(state.herbInventory, disaster.suppliesMoved ? .10 : .30);
        state.prey -= preyLost;
        const report = [
            `A wildfire swept through camp and scorched ${territory.name}.`,
            `The clan lost ${preyLost} prey and ${herbsLost} herbs. ${territory.name} will be harder to patrol through Day ${burnedUntil}.`
        ];

        const cats = livingCats();
        const exposed = cats.filter(cat => cat.id !== disaster.healerId);
        const evacuated = disaster.response?.action === "evacuate";
        const deathChance = evacuated ? .04 : disaster.warnClan ? .10 : .35;
        const deceased = cats.length > 1 && exposed.length && chance(deathChance)
            ? pick(exposed) : null;
        let livesLost = 0;
        if (deceased) {
            const result = recordDeath(deceased, `${deceased.name} died in the wildfire.`, undefined, cats);
            livesLost = Number(result.revived);
            report.push(result.message);
        }
        const survivors = cats.filter(cat => cat !== deceased && cat.id !== disaster.healerId);
        const maxInjuries = evacuated ? Number(chance(.40)) : disaster.warnClan ? 1 : rand(1, 3);
        const injuryCount = Math.min(survivors.length, maxInjuries);
        let severeInjuries = 0;
        for (let i = 0; i < injuryCount; i++) {
            const [cat] = survivors.splice(rand(0, survivors.length - 1), 1);
            const damage = rand(8, 18);
            const severe = !disaster.warnClan && damage >= 16;
            if (severe) severeInjuries++;
            cat.health = Math.max(1, cat.health - damage);
            CatConditions.add(cat, "burn", state.day, logEvent, 0, severe ? "severe" : "serious");
            const description = `${cat.name} suffered a ${severe ? "severe " : ""}burn while escaping the wildfire.`;
            report.push(description);
            rememberEvent(cat, "wildfire_injury", { description, importance: 4 });
        }
        const standing = recordDisasterStanding(disaster, {
            deaths: deceased && !livesLost ? 1 : 0, injuries: injuryCount, severeInjuries, livesLost
        });
        if (standing) report.push(standing);
        confirmDisasterOmen(disaster, report);
        const summary = report.join(" ");
        logEvent("disaster", summary);
        return summary;
    }

    function canAdviseOnWeather(cat) {
        return cat?.alive && cat.age >= 6 && cat.rank !== "Prisoner" && cat.rank !== "Kit";
    }

    function weatherCommander() {
        const cats = livingCats().filter(canAdviseOnWeather);
        return currentLeader() ?? cats.find(cat => cat.rank === "Deputy") ??
            cats.find(cat => cat.rank === "Medicine Cat") ?? cats.find(cat => cat.age >= 12) ?? cats[0];
    }

    function commandsWeatherResponse(commander, adviser) {
        return adviser === commander && ["Leader", "Deputy"].includes(commander.rank);
    }

    function canGiveLeaderAdvice(cat, leader, excluded = []) {
        return cat?.alive && cat !== leader && cat.age > 6 && cat.rank !== "Kit" &&
            cat.rank !== "Prisoner" && !cat.quarantined && !excluded.includes(cat.id);
    }

    function getLeaderAdvice(leader, choices, previous, excluded = []) {
        if (!choices.length) return;
        if (previous?.leaderId === leader.id && (previous.responded ||
            (canGiveLeaderAdvice(getCat(previous.catId), leader, excluded) && choices.some(choice => choice.id === previous.choiceId)))) {
            return previous;
        }
        const cat = pick(livingCats().filter(member => canGiveLeaderAdvice(member, leader, excluded) &&
            choices.some(choice => choice.id !== member.id)));
        if (cat) return { catId: cat.id, leaderId: leader.id, choiceId: pick(choices.filter(choice => choice.id !== cat.id)).id };
    }

    function leaderAdviceText(advice, choices) {
        const cat = getCat(advice?.catId);
        const choice = choices.find(option => option.id === advice?.choiceId);
        return cat && choice ? ` ${cat.name} suggests “${choice.text}.”` : "";
    }

    function respondToLeaderAdvice(leader, advice, choiceId) {
        if (!advice || advice.leaderId !== leader.id || advice.responded) return "";
        advice.responded = true;
        const cat = getCat(advice.catId);
        if (!canGiveLeaderAdvice(cat, leader)) return "";
        const agreed = choiceId === advice.choiceId;
        const invested = [cat.personality, cat.secondaryPersonality].some(trait => ["stubborn", "ambitious"].includes(trait));
        if (!agreed && (!invested || !chance(.45))) return "";
        Relationships.setRelationship(cat, leader, relationship(cat, leader) + (agreed ? 3 : -2), relationship(leader, cat));
        Leadership.adjustRespect(cat, leader, agreed ? 2 : -1);
        const message = agreed ? `${cat.name} appreciated that ${leader.name} followed the suggestion.` :
            `${cat.name} was upset that ${leader.name} chose a different plan.`;
        logEvent("leadership", message);
        return message;
    }

    function weatherResponseChoices(options, commander, adviser) {
        if (!adviser || commandsWeatherResponse(commander, adviser)) return options;
        if (adviser === commander) return [["defer", "Follow the camp's preparations"]];
        return [...options.map(([id, text]) => [id, `Suggest: ${text}`]), ["defer", `Leave the decision to ${commander.name}`]];
    }

    function decideWeatherResponse(commander, adviser, proposed, fallback) {
        if (!adviser || proposed === "defer") return { action: fallback, reaction: "" };
        if (commandsWeatherResponse(commander, adviser)) return { action: proposed, reaction: "" };
        if (adviser === commander) return { action: fallback, reaction: "" };
        const alreadyAgreed = proposed === fallback;
        const accepted = alreadyAgreed || chance(Leadership.disasterAdviceChance(
            Relationships.trustToward(commander, adviser), relationship(commander, adviser)
        ));
        if (!accepted) return { action: fallback,
            reaction: `${commander.name} listened to ${adviser.name} and decided to stick with the original plan.` };
        Relationships.adjustTrust(commander, adviser, 2);
        Leadership.adjustRespect(commander, adviser, 1);
        return { action: proposed, reaction: alreadyAgreed ? `${commander.name} agreed with ${adviser.name}'s suggestion.` :
            `${commander.name} took ${adviser.name}'s advice.` };
    }

    function showDisasterPlan() {
        const disaster = state.disaster;
        if (!disaster || disaster.day > state.day + 1 || disaster.response) return false;
        const player = playerCat();
        const adviser = canAdviseOnWeather(player) ? player : null;
        const commander = weatherCommander();
        if (!commander) return false;

        const wildfire = disaster.kind === "wildfire";
        const evacuation = wildfire ? "Lead the Clan out of camp" : "Get the Clan to higher ground";
        const supplies = wildfire ? "Bury the prey and herbs" : "Move prey and bedding above the flood line";
        const defaultAction = disaster.warnClan ? "save_stores" : "evacuate";
        const options = [["evacuate", evacuation], ["save_stores", supplies]];
        const choices = weatherResponseChoices(options, commander, adviser).map(([id, text]) => ({ id, text }));
        const makesDecision = commandsWeatherResponse(commander, adviser);
        if (makesDecision) {
            disaster.commandAdvice = getLeaderAdvice(commander, choices, disaster.commandAdvice);
        }
        const advice = makesDecision ? disaster.commandAdvice : null;

        function commit(proposed, speaker) {
            if (state.disaster !== disaster || disaster.response) return "";
            const { action, reaction } = decideWeatherResponse(commander, speaker, proposed, defaultAction);
            disaster.response = { action, leaderId: commander.id };
            if (action === "evacuate") disaster.warnClan = true;
            else disaster.suppliesMoved = true;
            const order = action === "evacuate" ? evacuation : supplies;
            const orderText = `${commander.name} decided to ${order[0].toLowerCase()}${order.slice(1)}.`;
            const description = reaction ? `${reaction} ${orderText}` : orderText;
            rememberEvent(commander, "disaster_response", { description, importance: 4 });
            logEvent("story", description);
            const response = speaker === commander && respondToLeaderAdvice(commander, advice, action);
            saveGame(false);
            return response ? `${description} ${response}` : description;
        }

        if (!adviser || (adviser === commander && !commandsWeatherResponse(commander, adviser))) {
            commit();
            return false;
        }

        const description = wildfire
            ? "Smoke rolls into camp. The fire is close enough that the Clan has time to leave or secure its stores."
            : "The river is rising fast. The Clan has time to reach higher ground or move its supplies above the flood line.";
        StoryEvents.showStoryEvent({
            title: wildfire ? "Smoke on the Wind" : "The River Is Rising",
            speaker: "commander",
            description: `${description} ${makesDecision ? "The Clan waits for your decision." : "{commander} asks what you think the Clan should do."}${leaderAdviceText(advice, choices)}`,
            decisionMaker: "adviser",
            choices
        }, { commander, adviser }, choice => {
            const outcome = commit(choice.id, adviser);
            render();
            if (outcome) showNotice(outcome);
        });
        return true;
    }

    function planManualPatrol(loc, candidates, player) {
        const eligible = patrolCandidates(loc, candidates);
        const playerGathers = player?.rank === "Medicine Cat" && player.lastHerbDay !== state.day &&
            eligible.includes(player) && canPatrol(player);
        const team = ClanPatrols.selectTeam(loc, eligible, player, playerGathers ? "healing" : undefined, undefined, canPatrol);
        const patrol = separatePatrolDuties(team, player);
        const healer = player?.rank === "Medicine Cat" && patrol.includes(player) && canPatrol(player)
            ? player : patrol.find(cat => cat.rank === "Medicine Cat" && canPatrol(cat));
        return { patrol, healer, patrolHealer: healer?.lastHerbDay !== state.day ? healer : undefined };
    }

    function resolveRescueDeaths(fallen, describeCause, preferredSurvivor) {
        const witnesses = preferredSurvivor ? [...fallen, preferredSurvivor] : fallen;
        const results = fallen.map(cat => recordDeath(cat, describeCause(cat), undefined, witnesses));
        if (fallen.some(cat => !cat.alive && cat.id === state.playerCatId)) {
            state.playerCatId = (preferredSurvivor?.alive ? preferredSurvivor : livingCats()[0])?.id ?? null;
        }
        if (fallen.some(cat => !cat.alive && cat.id === selectedCatId)) selectedCatId = state.playerCatId;
        resolveLeadershipVacancy();
        return results;
    }

    function runPatrol(locationId, returning = false) {
        const loc = LOCATIONS.find(l => l.id === locationId);
        if (!loc) return;

        const player = playerCat();
        const { patrol, healer, patrolHealer } = planManualPatrol(loc, livingCats(), player);
        if (!patrol.length) {
            showNotice(shortHuntCandidate()
                ? "No cats are ready for a regular patrol. Try a short hunt near camp."
                : "No cats are ready for another patrol today. Let the clan rest.");
            return;
        }

        if (healer?.lastHerbDay === state.day && healer.lastHerbNoticeDay !== state.day) {
            healer.lastHerbNoticeDay = state.day;
            saveGame(false);
            showNotice(`${healer.name} has already gathered herbs today. Choose a patrol to continue.`);
            return;
        }

        if (!returning && patrol.includes(player) && StoryEvents.readyAfterFall(player) && StoryEvents.showRecoveredPatrolChoice(player)) return;
        const refusal = loc.prey[1] > 0 && player?.rank === "Leader" && patrol.includes(player) ?
            declineVoluntaryPatrol(player, patrol, healer) : "";
        const result = resolvePatrol(loc, patrol, patrolHealer);
        showNotice([refusal, result].filter(Boolean).join(" "));
        render();
        if (!showBorderRecruitment() && !patrolHealer && loc.prey[1] > 0) handlePatrolConflict(patrol, true);
        saveGame(false);
    }

    function patrolReady(cat) {
        return cat.rank !== "Prisoner" && cat.rank !== "Kit" && !ClanDiscipline.hasChores(cat, state.day) &&
            cat.age >= 6 && cat.health > 20 && cat.energy > 15 && !cat.quarantined && !cat.pregnancy;
    }

    function canPatrol(cat) {
        return patrolReady(cat) && CatConditions.duty(cat, state.day) === "full";
    }

    function patrolCandidates(location, cats) {
        if (location.id !== "pinewood") return cats.filter(canPatrol);
        const weather = ClanWeather.patrolEffects(state, seasonName(), location);
        const predatorNearby = state.predatorRisk?.expiresDay > state.day;
        const lightRouteOpen = !predatorNearby && !weather.trailObscured && !weather.heatExhaustionRisk && !weather.risk;
        return cats.filter(cat => canPatrol(cat) ||
            (lightRouteOpen && patrolReady(cat) && CatConditions.duty(cat, state.day) === "light"));
    }

    function riverHasHighWater() {
        return ["rain", "thunderstorm"].includes(ClanWeather.active(state));
    }

    function canTrainNpcSkill(cat, skill) {
        const duty = CatConditions.duty(cat, state.day);
        if (ClanDiscipline.hasChores(cat, state.day) || duty === "rest" || (duty === "light" && !canPracticeInCamp(skill))) return false;
        if (skill === "swimming" && riverHasHighWater()) return false;
        const goal = ApprenticeExams.practiceGoal(cat, state.day);
        if (goal?.skill !== skill || goal.completedDay != null) return true;
        return goal.lastPracticeDay !== state.day && state.campRestDay !== state.day &&
            patrolReady(cat) && cat.health >= 35 && cat.energy >= 20 && state.prey >= 5;
    }

    function canPracticeInCamp(skill) {
        return skill === "stealth" || skill === "healing";
    }

    function recordExamPractice(cat, skill, mentor) {
        if (!ApprenticeExams.recordPractice(cat, skill, state.day)) return;
        const description = `${cat.name} finished practicing ${skill} for the next warrior exam.`;
        rememberEvent(cat, "exam_practice_completed", {
            description, importance: 2, participants: mentor ? [mentor.id] : []
        });
        logEvent("training", description);
    }

    function dailyPreyNeed(catCount = livingCats().length) {
        return Math.max(2, Math.ceil(catCount * .45));
    }

    function expectedMeals(cats = livingCats()) {
        return cats.filter(cat => cat.hunger + 14 > 35).length;
    }

    function mealForecastText() {
        const need = expectedMeals();
        return `${need} ${need === 1 ? "cat needs" : "cats need"} food tonight · ${state.prey} portions available` +
            (need > state.prey ? ` · ${need - state.prey} short` : "");
    }

    function canPlanCampRest() {
        const cats = livingCats();
        return cats.length > 0 && state.prey >= Math.max(1, expectedMeals(cats));
    }

    function toggleCampRest() {
        if (state.campRestDay === state.day + 1) delete state.campRestDay;
        else if (canPlanCampRest()) state.campRestDay = state.day + 1;
        saveGame(false);
        render();
    }

    function shortHuntCandidate(cats = livingCats(), mealsNeeded = expectedMeals(cats)) {
        if (state.lastShortHuntDay === state.day || state.prey >= mealsNeeded) return null;
        return cats.filter(cat => cat.age >= 6 && cat.health > 20 && cat.energy >= 10 &&
            !["Prisoner", "Kit"].includes(cat.rank) && !ClanDiscipline.hasChores(cat, state.day) &&
            !cat.pregnancy && CatConditions.duty(cat, state.day) !== "rest")
            .sort((a, b) => b.health - a.health || b.energy - a.energy)[0];
    }

    function runShortHunt(priority) {
        const hunter = shortHuntCandidate();
        if (!hunter) return;
        const message = resolveShortHunt(hunter, priority);
        saveGame(false);
        render();
        showNotice(message);
    }

    function collectShortHunt(hunter) {
        state.lastShortHuntDay = state.day;
        hunter.energy = Math.max(0, hunter.energy - 5);
        return rand(2, 4);
    }

    function feedingUrgency(cat) {
        if (cat.hunger > 75 && cat.health <= 35) return 2;
        if (cat.hunger >= 60 && cat.health < 60) return 1;
        return 0;
    }

    function resolveShortHunt(hunter, priority = "weakest") {
        const portions = collectShortHunt(hunter);
        const dutyRank = cat => cat.rank === "Medicine Cat" ? 0 :
            cat.age >= 6 && !cat.quarantined && CatConditions.skill(cat, "hunting") >= 4 ? 1 : 2;
        const fed = livingCats().filter(cat => cat.hunger > 35)
            .sort((a, b) => feedingUrgency(b) - feedingUrgency(a) ||
                (priority === "working" ? dutyRank(a) - dutyRank(b) : 0) ||
                a.health - b.health || b.hunger - a.hunger)
            .slice(0, portions);
        for (const cat of fed) {
            cat.hunger = Math.max(0, cat.hunger - rand(45, 55));
            if (cat.hunger <= 45 && cat.health <= 24) cat.health = Math.min(100, cat.health + 4);
        }
        state.prey += portions - fed.length;

        const meals = fed.length
            ? ` ${new Intl.ListFormat("en").format(fed.map(cat => cat.name))} ate first.`
            : " The catch went to the prey pile.";
        const message = `${hunter.name} brought back ${portions} prey from a short hunt near camp.${meals}`;
        logEvent("patrol", message);
        return message;
    }

    function runReliefHunt(cats, hungry, medicineDuty) {
        const leader = cats.find(cat => cat.rank === "Leader");
        const requiresEmergency = (leader && leader.id === state.playerCatId) || state.campRestDay === state.day;
        if (requiresEmergency && state.prey >= hungry.filter(cat => feedingUrgency(cat) === 2).length) return;
        const available = cats.filter(cat => cat.id !== state.playerCatId && !medicineDuty.has(cat.id));
        const hunter = shortHuntCandidate(available, hungry.length);
        if (!hunter) return;
        const portions = collectShortHunt(hunter);
        state.prey += portions;
        logEvent("patrol", `${hunter.name} brought back ${portions} prey from a short hunt before the Clan shared its meals.`);
        return hunter;
    }

    function hasShelteredHuntFallback(loc, weather, goal) {
        return loc.id === "pinewood" && weather.risk === 0 && goal.name === "hunting" && goal.score >= 5;
    }

    function applyPatrolHeat(patrol, risk) {
        if (!risk) return [];
        const affected = [];
        for (const cat of patrol) {
            if (!cat.alive || cat.conditions?.some(condition => condition.id === "heatExhaustion") || !chance(risk)) continue;
            const severity = cat.energy <= 25 ? "serious" : "mild";
            CatConditions.add(cat, "heatExhaustion", state.day, logEvent, 0, severity);
            affected.push(`${cat.name} developed ${severity} heat exhaustion.`);
        }
        return affected;
    }

    function resolvePatrol(loc, patrol, healer) {
        GrowingUp.patrol(patrol, livingCats());
        CatConditions.recordContact(patrol, "patrol", state.day);
        for (const cat of patrol) CatConditions.recordOutdoorActivity(cat, state.day, logEvent);
        for (const cat of patrol.filter(StoryEvents.readyAfterFall)) StoryEvents.rememberReturnPatrol(cat, loc);
        const weather = ClanWeather.patrolEffects(state, seasonName(), loc);
        const plan = ClanPatrols.plan(loc, patrol, weather, healer, canPatrol);
        const { goal, safety, yieldRole } = plan;

        for (const cat of patrol) {
            cat.energy = clamp(cat.energy - rand(10, 22) - weather.energy + plan.energySaved, 0, 100);
            cat.hunger = clamp(cat.hunger + rand(8, 15), 0, 100);
            cat.experience += rand(1, 3);
        }

        const predatorRisk = activePredatorRisk();
        if (chance(predatorRisk)) {
            const result = window.StoryEvents.resolveFootprintsEncounter(patrol, false, predatorRisk, true);
            const outcome = [applyEncounterResult(result, patrol), ...applyPatrolHeat(patrol, weather.heatExhaustionRisk)].join(" ");
            if (result.successful) strengthenPatrolRelationships(patrol);
            logEvent("patrol", outcome);
            return outcome;
        }

        const success = !healer && chance(plan.goalChance);
        const injury = chance(plan.injuryChance);
        const names = new Intl.ListFormat("en").format(patrol.map(cat => cat.name));
        const report = [...plan.approaches];
        if (loc.id === "pinewood" && !weather.trailObscured) {
            for (const cat of patrol) cat.knowsPinewoodRoute = true;
        }
        let completedGoal = false;
        if (healer) {
            const stock = ClanHerbs.total(state.herbInventory);
            report.push(gatherHerbs(healer, loc, { logGathering: false }));
            completedGoal = ClanHerbs.total(state.herbInventory) > stock;
        } else if (loc.id === "moonpool") {
            if (success) {
                completedGoal = true;
                const sign = `${goal.lead.name} saw three ripples cross Moonpool Hollow against the wind.`;
                goal.lead.moonpoolSignDay = state.day;
                rememberEvent(goal.lead, "moonpool_sign", { description: sign, importance: 3 });
                logEvent("lore", sign);
                report.push(sign);
            } else {
                report.push(`${names} visited Moonpool Hollow. The water held only their reflections.`);
            }
        } else if (success) {
            const prey = ClanQuirks.patrolPrey(patrol, Math.max(0, rand(loc.prey[0], loc.prey[1]) + weather.prey + plan.bonusPrey));
            state.prey += prey;
            completedGoal = prey > 0 || goal.name === "curiosity";
            if (goal.name === "curiosity") {
                report.push(`${goal.lead.name} discovered a passage beneath the stone walls of ${loc.name}.`);
                if (prey) report.push(`The patrol also returned with ${prey} prey.`);
            } else {
                report.push(prey
                    ? `${goal.lead.name} led the hunt at ${loc.name}. The patrol brought back ${prey} prey.`
                    : `${goal.lead.name} led the hunt at ${loc.name}, but the patrol returned empty-pawed.`);
            }
            if (plan.bonusPrey && yieldRole && prey) {
                report.push(yieldRole.name === "swimming"
                    ? `${yieldRole.lead.name} reached a deeper fishing spot.`
                    : `${yieldRole.lead.name} crept close to prey without being seen.`);
            }
        } else if (hasShelteredHuntFallback(loc, weather, goal)) {
            state.prey++;
            completedGoal = true;
            report.push(`The main hunt went poorly, but ${goal.lead.name} found one prey near the sheltered trail.`);
        } else {
            report.push(goal.name === "curiosity"
                ? `${goal.lead.name} searched ${loc.name} but found nothing of interest.`
                : `${goal.lead.name} led the hunt at ${loc.name}, but the patrol returned empty-pawed.`);
        }

        if (injury) {
            const hurt = pick(patrol);
            const medic = ClanPatrols.role(patrol, "healing");
            const aid = medic.score >= 4 ? Math.floor(medic.score / 2) : 0;
            const damage = Math.min(hurt.health - 1, rand(6, 14) - aid);
            hurt.health -= damage;
            CatConditions.add(hurt, "scrape", state.day, logEvent);
            report.push(`${hurt.name} was hurt along the route (-${damage} health).`);
            if (aid) report.push(`${medic.lead.name} tended the injury on the way home.`);
        } else {
            report.push(`${safety.lead.name} guided the patrol home safely.`);
        }
        if (plan.energySaved) {
            report.push(`${plan.stamina.lead.name} set a steady pace, saving each cat ${plan.energySaved} energy.`);
        }

        if (chance(.25)) {
            const swimmers = loc.id === "river" ? patrol.filter(cat => cat.alive && (cat.skills.swimming ?? 0) < 10) : [];
            const practiced = swimmers.length ? safety : pick([goal, safety]);
            const learner = swimmers.length
                ? swimmers.find(cat => cat.rank === "Apprentice" &&
                    (cat.skills.swimming ?? 0) < (safety.lead.skills.swimming ?? 0)) ?? pick(swimmers)
                : patrol.find(cat => cat.rank === "Apprentice" && cat !== practiced.lead &&
                    (cat.skills[practiced.name] ?? 0) < (practiced.lead.skills[practiced.name] ?? 0)) ?? practiced.lead;
            const current = learner.skills[practiced.name] ?? 0;
            if (current < 10) {
                learner.skills[practiced.name] = current + 1;
                report.push(swimmers.length
                    ? `${learner.name} practiced swimming in the current at ${loc.name} and improved to ${current + 1}/10.`
                    : `${learner.name} gained practice in ${practiced.name}.`);
            }
        }
        const outcome = [...report, ...applyPatrolHeat(patrol, weather.heatExhaustionRisk)].join(" ");
        if (completedGoal) {
            strengthenPatrolRelationships(patrol);
            if (goal.name === "hunting") recordPatrolCompetition(patrol, goal);
            if (loc.id === "pinewood" && !healer && !injury) ClanIncidents.considerPatrolConflict(patrol);
        }
        logEvent("patrol", outcome);
        tryBorderRecruitment(loc, patrol);
        return outcome;
    }

    function makeBorderVisitor(origin, minAge = 6, reservedPrefixes = []) {
        const age = rand(minAge, ELDER_MIN_AGE);
        const genes = randomGenes();
        return makeCat({
            id: crypto.randomUUID?.(),
            age,
            genes,
            prefix: getUniquePrefix(genes, reservedPrefixes),
            skills: origin === "kittypet" ? { ...kitSkills(), climbing: 1 } : undefined
        });
    }

    function admitBorderVisitors(visitors, origin) {
        for (const cat of visitors) {
            cat.origin = origin;
            state.cats.push(cat);
        }
        const cats = livingCats();
        const leader = currentLeader() ?? cats.find(cat => cat.rank === "Deputy");
        for (const cat of visitors.filter(cat => cat.rank === "Apprentice")) {
            const mentor = chooseApprenticeMentor(leader ?? cat, cats);
            if (!mentor) continue;
            cat.mentorId = mentor.id;
            logEvent("training", `${mentor.name} took ${cat.name} as an apprentice.`);
        }
        updateCrushEligibility();
    }

    function finishBorderRecruitment({ visitor, origin }, actor, result) {
        delete state.borderRecruitment;
        if (result === "decline") state.nextBorderRecruitmentDay = state.day + 3 * DAYS_PER_MOON;
        let description;
        if (result === "join") {
            admitBorderVisitors([visitor], origin);
            description = `${actor.name} welcomed ${visitor.name}, a former ${origin}, into the Clan as a ${visitor.rank.toLowerCase()}.`;
            recordCatEvent("border_recruitment", [actor, visitor], { description, importance: 3 });
        } else {
            const strangerName = origin === "loner" ? visitor.prefix : visitor.name;
            if (result === "decline") {
                const contacts = state.knownOutsiders ??= [];
                contacts.push({ cat: { id: visitor.id, name: strangerName, alive: true }, contactId: actor.id, day: state.day });
            }
            description = result === "leave"
                ? `${actor.name} let ${strangerName}, a ${origin} at the border, go on their way.`
                : `${strangerName}, a ${origin} at the border, declined ${actor.name}'s invitation to join the Clan.`;
        }
        logEvent("recruitment", description);
        return description;
    }

    function tryBorderRecruitment(location, patrol) {
        if (!BorderRecruitment.BORDER_ROUTES.has(location.id) ||
            state.day < (state.nextBorderRecruitmentDay ?? 0) || state.borderRecruitment ||
            !chance(BorderRecruitment.ENCOUNTER_CHANCE)) return;

        const finder = patrol.find(cat => cat.id === state.playerCatId) ?? patrol[0];
        const origin = pick(["loner", "kittypet"]);
        state.borderRecruitment = { actorId: finder.id, origin, visitor: makeBorderVisitor(origin) };
        state.nextBorderRecruitmentDay = state.day + 6 * DAYS_PER_MOON;
    }

    function showBorderRecruitment() {
        const encounter = state.borderRecruitment;
        if (!encounter) return false;
        const { visitor, origin } = encounter;
        const actor = getCat(state.playerCatId);
        if (!actor) return false;
        const event = BorderRecruitment.conversation(visitor, origin, encounter.actorId !== actor.id);
        event.startNode = encounter.node;
        event.onDialogueStep = node => {
            encounter.node = node;
            saveGame(false);
        };
        const stranger = origin === "loner" ? { ...visitor, name: visitor.prefix } : visitor;
        StoryEvents.showStoryEvent(event, { visitor: stranger, actor }, choice => {
            const description = finishBorderRecruitment(encounter, actor, choice.id);
            saveGame(false);
            render();
            showNotice(description);
        });
        return true;
    }

    function checkBorderRecovery() {
        const population = livingCats().length;
        const probability = BorderRecruitment.recoveryChance(population);
        if (!probability || state.lastBorderRecoveryDay === state.day) return;
        state.lastBorderRecoveryDay = state.day;
        if (!chance(probability)) return;

        const restart = population === 0;
        const size = restart ? 5 : rand(1, 4);
        const visitors = [];
        for (let i = 0; i < size; i++) {
            const minAge = restart || i === 0 ? 12 : 6;
            visitors.push(makeBorderVisitor("loner", minAge, visitors.map(cat => cat.prefix)));
        }
        const medicineCat = restart ? visitors.reduce((best, cat) =>
            cat.skills.healing > best.skills.healing ? cat : best) : null;
        if (medicineCat) medicineCat.rank = "Medicine Cat";
        admitBorderVisitors(visitors, "loner");
        state.borderRecovery = { ids: visitors.map(cat => cat.id), choosePov: restart };
        const names = new Intl.ListFormat("en").format(visitors.map(cat => cat.name));
        logEvent("recruitment", `${names} came to the border, joined the Clan, and promised to help rebuild.`);
        if (medicineCat) logEvent("rank", `${medicineCat.name} took charge of the medicine den as the Clan's medicine cat.`);
    }

    function showBorderRecovery() {
        const recovery = state.borderRecovery;
        if (!recovery) return false;
        const visitors = recovery.ids.map(getCat).filter(Boolean);
        if (!visitors.length) {
            delete state.borderRecovery;
            saveGame(false);
            return false;
        }
        const medicineCat = visitors.find(cat => cat.rank === "Medicine Cat");
        const description = recovery.choosePov
            ? 'Five loners cross the border and find camp deserted. They agree to rebuild the Clan. "Let’s check the dens and see what we can save."'
            : visitors.length === 1
                ? '{visitor} waits at the border. "I’ve seen how few of you are left. I can hunt and stand watch. Show me where you keep your prey pile."'
                : '{visitor} steps forward from the group at the border. "We’ve seen how few of you are left. We can hunt and stand watch. Show us where you keep your prey pile."';
        StoryEvents.showStoryEvent({
            title: "When the Clan Is Down to Four",
            speaker: "visitor",
            description: recovery.choosePov && medicineCat
                ? `${description} ${medicineCat.name} offers to take charge of the medicine den.`
                : description,
            playerChoice: true,
            choices: recovery.choosePov
                ? visitors.map(cat => ({
                    id: cat.id,
                    text: `Play as ${cat.name}${cat === medicineCat ? " (Medicine Cat)" : ""}`
                }))
                : [{ id: "continue", text: "Welcome the new clanmates" }]
        }, { visitor: visitors[0] }, choice => {
            if (recovery.choosePov) {
                state.playerCatId = selectedCatId = choice.id;
                clanProfileOpen = false;
            }
            delete state.borderRecovery;
            if (recovery.choosePov) resolveLeadershipVacancy();
            switchView("camp");
            saveGame(false);
            render();
        });
        return true;
    }

    function recordPatrolCompetition(patrol, { lead, name, score }) {
        if (!lead.alive || !Relationships.patrolCompetitor(lead)) return;
        const contest = `patrol_contest_${name}`;
        const rivalryEvent = { id: "patrol_lead_rivalry", pairCooldown: 25 };
        const contenders = patrol.filter(cat => cat !== lead && cat.alive && Relationships.patrolCompetitor(cat) &&
            CatConditions.skill(cat, name) >= Math.max(3, score - 2) &&
            !Relationships.enmityWith(cat, lead) && !Relationships.enmityWith(lead, cat));
        for (const contender of contenders) {
            const last = StoryEvents.lastPairEventDay(contest, lead, contender);
            if (last === state.day) continue;
            StoryEvents.recordPairEvent(contest, lead, contender);
            if (last == null || state.day - last > 20 ||
                Relationships.rivalriesWith(contender, lead).some(rivalry => rivalry.kind === "patrol_lead") ||
                !StoryEvents.canPairExperienceEvent(rivalryEvent, lead, contender) ||
                !chance(Relationships.rivalryDrive(contender))) continue;
            if (Relationships.startRivalry(contender, lead, "patrol_lead", name, state.day)) {
                StoryEvents.recordPairEvent(rivalryEvent.id, lead, contender);
                recordCatEvent(rivalryEvent.id, [contender, lead], {
                    description: `${contender.name} and ${lead.name} had both tracked prey on several outings. ${contender.name} made it clear ${lead.name} would have competition for the lead next time.`,
                    importance: 3, logToChronicle: true
                });
            }
        }
    }


    function strengthenPatrolRelationships(patrol) {
        Relationships.strengthenSharedBonds(patrol);
        ClanSocial.successfulPatrol(patrol);
        const survivors = patrol.filter(cat => cat.alive);
        for (const [index, first] of survivors.entries()) {
            for (const second of survivors.slice(index + 1)) {
                StoryEvents.rememberRivalPatrol(first, second);
                if (!Relationships.enmityWith(first, second) && !Relationships.enmityWith(second, first)) {
                    refreshMutualCrush(first, second);
                }
            }
        }
    }

    function handlePatrolConflict(patrol, playerPatrol = false) {
        if (!$("questCard").hidden) return;
        const survivors = patrol.filter(cat => cat.alive);
        const scenes = [];
        for (const actor of survivors) {
            for (const other of survivors) {
                if (actor === other) continue;
                const rivalry = Relationships.rivalriesWith(actor, other)
                    .filter(entry => entry.startedDay !== state.day)
                    .reduce((strongest, entry) => !strongest || entry.intensity > strongest.intensity ? entry : strongest, null);
                const enmity = Relationships.enmityWith(actor, other);
                for (const conflict of [enmity, rivalry].filter(Boolean)) {
                    const event = StoryEvents.buildPatrolConflict(actor, other, conflict === enmity, rivalry);
                    if (StoryEvents.canPairExperienceEvent(event, actor, other)) {
                        scenes.push({
                            actor, other, event,
                            rivalry: conflict === rivalry ? rivalry : null,
                            enmity: conflict === enmity ? enmity : null
                        });
                    }
                }
            }
        }
        const playerScenes = scenes.filter(scene => scene.actor.id === state.playerCatId);
        if (!scenes.length) return;
        const scene = pick(playerScenes.length ? playerScenes : scenes);
        const understanding = ClanSocial.patrolUnderstanding(scene.actor, scene.other);
        if (!chance((.16 + .12 * (scene.enmity?.distrust ?? scene.rivalry.intensity) +
            Relationships.rivalryDrive(scene.actor) / 2) *
            (understanding && !scene.enmity ? .45 : 1))) return;
        const { actor, other, rivalry, enmity, event } = scene;
        const participants = { actor, other };

        function resolve(choice) {
            let outcome = choice.outcome;
            if (choice.id === "accept") {
                if (Relationships.easeDistrust(actor, other)) {
                    outcome += ` ${actor.name} let go of ${CatPronouns.get(actor).possessive} grudge.`;
                }
                Relationships.setRelationship(actor, other, relationship(actor, other) + 4, relationship(other, actor));
                Relationships.adjustTrust(actor, other, 3);
            } else if (choice.id === "rematch") {
                Relationships.adjustRivalry(actor, other, rivalry, 1, state.day);
            } else if (choice.id === "concede") {
                Relationships.adjustRivalry(actor, other, rivalry, -1, state.day);
                const grudge = Relationships.grudgeWith(other, actor);
                const offense = grudge?.grievances.findLast(entry => ["unfair_accusation", "patrol_credit"].includes(entry.cause));
                if (offense) Relationships.resolveGrievance(other, actor, offense.incidentId);
                Relationships.setRelationship(actor, other, relationship(actor, other) + 2, relationship(other, actor) + 3);
                Relationships.adjustTrust(other, actor, 3);
            } else if (choice.id === "accuse" || choice.id === "claim") {
                const accusation = choice.id === "accuse";
                const enemiesBefore = Relationships.enmityWith(other, actor);
                Relationships.recordGrievance(other, actor, accusation ? "unfair_accusation" : "patrol_credit",
                    `hunt:${state.day}:${actor.id}:${other.id}`, state.day);
                Relationships.setRelationship(other, actor, relationship(other, actor) - (accusation ? 8 : 4), relationship(actor, other));
                Relationships.adjustTrust(other, actor, accusation ? -6 : -3);
                if (!enemiesBefore && Relationships.enmityWith(other, actor)) {
                    outcome += ` With the earlier grievance still unsettled, ${other.name} now sees ${actor.name} as an enemy.`;
                }
            }
            recordCatEvent(enmity ? "patrol_trust" : "patrol_rivalry", [actor, other], {
                description: outcome, importance: 3, logToChronicle: true
            });
            if (playerPatrol) {
                saveGame(false);
                render();
                showNotice(outcome);
            }
        }

        if (actor.id === state.playerCatId) {
            StoryEvents.showStoryEvent(event, participants, resolve);
            return;
        }
        const confrontational = ["proud", "stubborn"].includes(actor.personality);
        const drive = Relationships.rivalryDrive(actor);
        let choiceId;
        if (enmity) {
            choiceId = chance(confrontational || actor.personality === "wary" ? .30 : .65) ? "accept" : "doubt";
        } else if (event.choices.some(choice => choice.id === "accuse") && confrontational && chance(.25)) {
            choiceId = "accuse";
        } else if (event.choices.some(choice => choice.id === "claim") && chance(actor.personality === "ambitious" ? .22 : drive / 3)) {
            choiceId = "claim";
        } else {
            choiceId = chance(.25 + drive) ? "rematch" : "concede";
        }
        StoryEvents.recordEventParticipants(event, participants);
        resolve(event.choices.find(choice => choice.id === choiceId));
    }

    function overallSkill(cat) {
        const skills = Object.keys(cat.skills ?? {});
        return skills.reduce((sum, skill) => sum + CatConditions.skill(cat, skill), 0) /
            Math.max(1, skills.length);
    }

    function deputyCandidates(leader) {
        if (leader?.rank !== "Leader" || !leader.alive) return [];
        const cats = livingCats();
        if (cats.some(cat => cat.rank === "Deputy")) return [];
        return eligibleWarriors(cats);
    }

    function eligibleWarriors(cats) {
        return cats.filter(cat => cat.rank === "Warrior" && cat.age >= 12 && cat.health > 0);
    }

    function currentLeader() {
        return livingCats().find(cat => cat.rank === "Leader");
    }

    function canLeadMeeting(leader) {
        return leader?.alive && leader.rank === "Leader" && !leader.quarantined && leader.health > 20;
    }

    function moonpoolDelay(leader) {
        if (!patrolReady(leader) || CatConditions.duty(leader, state.day) !== "full") {
            return "The leader needs to recover before traveling to Moonpool Hollow.";
        }
        if (["thunderstorm", "snow"].includes(ClanWeather.active(state))) {
            return "The trail to Moonpool Hollow is unsafe in this weather.";
        }
        return "";
    }

    function exposedBetrayal(leader) {
        return Object.values(state.deathberryIncidents ?? {}).find(incident =>
            incident.healerId === leader.id && incident.publicDay != null && incident.motive !== "mercy" &&
            !leader.leadershipAmends?.includes(incident.id));
    }

    function leaderScene(title, description, leader, choices, resolve, askClanmate = true) {
        if (!$("questCard").hidden) {
            showNotice("Finish the current scene before taking another leader action.");
            return;
        }
        const advice = askClanmate && choices.length > 1 ? dailyLeaderAdvice(leader, title, choices) : null;
        StoryEvents.showStoryEvent({ title, description: description + leaderAdviceText(advice, choices), choices,
            decisionMaker: "leader" }, { leader }, choice => {
            if (playerCat() !== leader || leader.rank !== "Leader") return;
            const message = resolve(choice.id);
            const response = respondToLeaderAdvice(leader, advice, choice.id);
            saveGame(false);
            render();
            if (message || response) showNotice([message, response].filter(Boolean).join(" "));
        });
    }

    function dailyLeaderAdvice(leader, topic, choices) {
        if (leader.dailyAdvice?.day !== state.day) leader.dailyAdvice = { day: state.day, topics: {} };
        const topics = leader.dailyAdvice.topics;
        const earlier = topics[topic];
        if (earlier?.responded) return;
        return topics[topic] = getLeaderAdvice(leader, choices, earlier);
    }

    function moonpoolVisit(leader, playScene = false) {
        if (!leader?.alive || leader.rank !== "Leader" || leader.leaderLives != null) return;
        const delay = moonpoolDelay(leader);
        if (delay) return delay;
        const escort = livingCats().find(cat => cat.rank === "Medicine Cat" && patrolReady(cat));
        const travel = `${leader.name} traveled to Moonpool Hollow ${escort ? `with ${escort.name}` : "alone"}.`;
        const betrayal = exposedBetrayal(leader);
        if (betrayal) {
            const refusal = `${travel} StarClan withheld the nine lives and asked ${leader.name} to answer publicly for what happened to ${betrayal.patientName}.`;
            if (leader.moonpoolRefusal !== betrayal.id) {
                leader.moonpoolRefusal = betrayal.id;
                adjustFaith(leader, -4);
                recordCatEvent("nine_lives_refused", [leader, escort].filter(Boolean), { description: refusal, importance: 5 });
                logEvent("rank", refusal);
            }
            if (playScene) leaderScene("The Silent Hollow", refusal, leader, [{ id: "return", text: "Return to camp" }], () => refusal);
            return refusal;
        }

        const visitors = state.starClan.filter(cat => !ClanIncidents.isVictimOf(leader.id, cat.id))
            .sort((a, b) => relationship(leader, b) - relationship(leader, a));
        const formerLeader = visitors.find(cat => cat !== visitors[0] && cat.rank === "Leader") ?? visitors[1];
        const gifts = [
            [visitors[0], "courage to take responsibility when the right choice is difficult"],
            [formerLeader,
                "judgment to hear an objection before making a decision"],
            [visitors.find(cat => cat !== visitors[0] && cat !== formerLeader),
                "patience to tend to old hurts"]
        ];
        const description = `${travel} ${gifts.map(([visitor, gift]) =>
            `${visitor?.name ?? "An ancestor"} offered ${leader.name} a life for ${gift}.`).join(" ")} The gathered ancestors offered the remaining six.`;
        const accept = () => {
            if (!Leadership.bless(leader)) return;
            adjustFaith(leader, 8);
            delete leader.moonpoolRefusal;
            leader.nextLeaderDreamDay = state.day + 3;
            const message = `${description} ${leader.name} returned with nine lives.`;
            recordCatEvent("nine_lives", [leader, escort].filter(Boolean), { description: message, importance: 5 });
            logEvent("rank", message);
            return message;
        };
        if (!playScene) return accept();
        leaderScene("Nine Lives at Moonpool Hollow", description, leader,
            [{ id: "accept", text: "Accept StarClan's gifts" }, { id: "later", text: "Return to camp for now" }],
            choice => choice === "accept" ? accept() : `${leader.name} returned to camp. The ceremony can be resumed later.`);
    }

    function rollLeaderDream() {
        const leader = currentLeader();
        if (!leader?.leaderLives || leader.leaderDream || state.day < (leader.nextLeaderDreamDay ?? state.day) ||
            !chance(.06 + (leader.faith ?? 50) / 500)) return;
        const visitor = pick(state.starClan.filter(cat => !ClanIncidents.isVictimOf(leader.id, cat.id)));
        const threat = state.disaster?.day > state.day && !state.disaster.omenSeen ? state.disaster : null;
        const visitorName = visitor?.name ?? "An ancestor";
        const grievance = leaderGrievance(leader);
        const description = threat ? `${visitorName} showed ${leader.name} a vision of ${threat.kind === "wildfire" ?
            "embers flying toward camp" : "water rising around the nursery"}.` :
            grievance ? `${visitorName} asked ${leader.name} to listen to the cats whose voices go unheard at meetings.` :
                `${visitorName} visited ${leader.name} in a dream and spoke about the cats who once guarded the Clan.`;
        leader.nextLeaderDreamDay = state.day + 10;
        leader.leaderDream = { description, visitorId: visitor?.id, threatDay: threat?.day, kind: threat?.kind };
        if (threat) {
            threat.omenSeen = true;
            threat.omenDreamerId = leader.id;
        }
        if (leader !== playerCat()) resolveLeaderDream(leader, chance((leader.faith ?? 50) / 100));
    }

    function resolveLeaderDream(leader, share) {
        const dream = leader.leaderDream;
        if (!dream) return;
        delete leader.leaderDream;
        const shared = `${leader.name} called a Clan meeting to share the dream.`;
        let message = dream.description;
        if (dream.threatDay == null) adjustFaith(leader, 1);
        if (share) {
            message += ` ${shared}`;
            const threat = state.disaster;
            if (threat?.day > state.day && threat.day === dream.threatDay && threat.kind === dream.kind) {
                const listeners = meetingCats(leader);
                const support = listeners.filter(cat => Relationships.trustToward(cat, leader) >= 35);
                if (!listeners.length || support.length * 2 >= listeners.length) {
                    threat.warnClan = true;
                    message += " The Clan began preparing before dawn.";
                } else {
                    Leadership.changeUnrest(state, 5);
                    message += " Too few cats trusted the warning to organize camp-wide preparations.";
                }
            }
            leader.lastClanMeetingDay = state.day;
            logEvent("dream", message);
        }
        rememberEvent(leader, "starclan_dream", {
            description: message, importance: 4, participants: dream.visitorId ? [dream.visitorId] : [],
            privateOwnerId: share ? undefined : leader.id
        });
        return message;
    }

    function meetingCats(leader) {
        return livingCats().filter(cat => cat !== leader && cat.age >= 6 &&
            cat.rank !== "Prisoner" && !cat.quarantined);
    }

    function leaderGrievance(leader) {
        return state.leaderGrievances?.find(entry => entry.leaderId === leader.id && getCat(entry.catId));
    }

    function decisionObjection(leader, cats, concern) {
        const contenders = cats.map(cat => Leadership.objection(cat, leader, concern, Relationships.trustToward(cat, leader)))
            .sort((a, b) => b.chance - a.chance);
        const strongest = contenders[0];
        return strongest && chance(strongest.chance) ? strongest : null;
    }

    function recordLeaderObjection(leader, objection, topic, response = "stand", details = {}) {
        const cat = getCat(objection.catId);
        if (!cat) return "";
        const intent = objection.reason === "intentions";
        if (response === "stand") {
            if (intent) Relationships.adjustTrust(cat, leader, -5);
            else Leadership.adjustRespect(cat, leader, -5);
            Leadership.changeUnrest(state, 12);
            const grievances = state.leaderGrievances ??= [];
            if (!grievances.some(entry => entry.catId === cat.id && entry.topic === topic && entry.leaderId === leader.id)) {
                grievances.push({ ...objection, ...details, leaderId: leader.id, topic, day: state.day });
            }
        } else {
            if (intent) Relationships.adjustTrust(cat, leader, response === "revise" ? 6 : 3);
            else Leadership.adjustRespect(cat, leader, response === "revise" ? 6 : 3);
            Leadership.changeUnrest(state, response === "revise" ? -12 : -8);
        }
        const reply = { stand: "stood by the decision", explain: "heard the concern and explained the decision",
            revise: "agreed to reconsider the decision" }[response];
        const message = `${cat.name} questioned ${leader.name}'s ${objection.reason} about ${topic}. ${leader.name} ${reply}.`;
        recordCatEvent("leader_objection", [cat, leader], { description: message, importance: 3 });
        logEvent("leadership", message);
        return message;
    }

    function leaderCeremonyCandidates() {
        const cats = livingCats().filter(cat => cat.health > 0);
        return {
            kits: cats.filter(cat => cat.rank === "Kit" && cat.age >= ClanDiscipline.progressAge(cat)),
            graduates: cats.filter(cat => ApprenticeExams.isCandidate(cat) && cat.age >= ClanDiscipline.progressAge(cat) &&
                cat.warriorExam?.promoteDay <= state.day)
        };
    }

    function mentorWorkload(cat, cats = livingCats()) {
        return cats.filter(apprentice => apprentice.rank === "Apprentice" && apprentice.mentorId === cat.id).length;
    }

    function mentorLabel(mentor) {
        const skills = ["hunting", "fighting", "climbing", "swimming"];
        const strongest = skills.reduce((best, skill) =>
            CatConditions.skill(mentor, skill) > CatConditions.skill(mentor, best) ? skill : best);
        const load = mentorWorkload(mentor);
        return `${mentor.name} · ${strongest} ${CatConditions.skill(mentor, strongest)} · ${load} ${load === 1 ? "apprentice" : "apprentices"}`;
    }

    function pendingDisciplineCases(leader) {
        return canLeadMeeting(leader) ? ClanDiscipline.pending(state, getCat) : [];
    }

    function disciplineCase(leader) {
        return pendingDisciplineCases(leader)[0];
    }

    function disciplineScene(title, description, actor, choices, resolve) {
        StoryEvents.showStoryEvent({ title, description, choices, decisionMaker: "actor" }, { actor }, choice => {
            const message = resolve(choice.id);
            saveGame(false);
            render();
            if (message) showNotice(message);
        });
    }

    function recordDisciplineResponse(cat, entry, leader, choice) {
        const response = ClanDiscipline.react(cat, leader, choice, entry.ruling.fair, state.day);
        const victim = getCat(entry.victimId);
        if (victim?.alive && response === "rehabilitated" && Relationships.trustToward(victim, cat) >= 25) {
            Relationships.adjustTrust(victim, cat, 4);
            Relationships.setRelationship(victim, cat, relationship(victim, cat) + 3, relationship(cat, victim));
        }
        const action = { rehabilitated: "took responsibility for the harm", compliant: "accepted the terms of the sentence",
            resentful: "grew resentful over the sentence" }[response];
        const message = `${cat.name} ${action}.`;
        logEvent("discipline", message);
        return message;
    }

    function hearDisciplineCase(leader, entry) {
        if (leader !== currentLeader() || disciplineCase(leader) !== entry) return false;
        const accused = getCat(entry.accusedId);
        const victim = getCat(entry.victimId) ?? state.starClan.find(cat => cat.id === entry.victimId);
        const choices = ClanDiscipline.options(state, accused, entry);
        const disciplineRecommendation = ClanDiscipline.recommended(state, accused, entry, choices);
        const recommended = choices.some(choice => choice.id === "exile") &&
            (Relationships.trustToward(leader, accused) < 25 ||
                livingCats().filter(cat => cat !== accused && Relationships.trustToward(cat, accused) < 30).length > livingCats().length / 2)
            ? choices.find(choice => choice.id === "exile") : disciplineRecommendation;
        const description = `${accused.name} faces a hearing for ${ClanDiscipline.label(entry)}${victim ? ` involving ${victim.name}` : ""}.`;
        const playerLeads = leader === playerCat();
        const rulings = playerLeads ? [...choices, { id: "no_punishment" }] : choices;
        const sentences = rulings.map(choice => ({ id: choice.id, text: ClanDiscipline.sentenceLabel(choice) }));
        if (playerLeads) {
            entry.leaderAdvice = getLeaderAdvice(leader, sentences, entry.leaderAdvice, [accused.id, victim?.id]);
        }
        const finish = (id, response) => {
            if (leader !== currentLeader() || disciplineCase(leader) !== entry) return;
            const chosen = rulings.find(choice => choice.id === id);
            if (!chosen) return;
            const involved = leader.id === entry.victimId;
            const witnesses = entry.witnessIds.map(getCat).filter(Boolean);
            const challenger = witnesses.find(cat => cat.rank === "Deputy" || cat.rank === "Medicine Cat");
            const overruled = involved && chosen !== recommended && challenger && entry.witnessIds.length >= 2;
            const reduced = response === "contest" && involved && challenger && entry.witnessIds.length >= 2 &&
                chosen !== choices[0] && chosen.id !== "exile";
            const sentence = overruled ? recommended : reduced ? choices[0] : chosen;
            ClanDiscipline.apply(state, accused, entry, leader, sentence, livingCats());
            entry.ruling.fair = sentence === recommended || reduced || entry.kind === "killing";
            if (involved && (chosen !== recommended || reduced)) {
                for (const witness of witnesses) {
                    Relationships.adjustTrust(witness, leader, -7);
                    Leadership.adjustRespect(witness, leader, -5);
                }
                Leadership.changeUnrest(state, 8);
            }
            const objection = response === "contest" ? ` ${accused.name} contested the proposed punishment.` :
                response === "refuse" ? ` ${accused.name} spoke against the proposed punishment.` : "";
            const decision = overruled || reduced ? ` ${challenger.name} challenged the proposed sentence, and ${leader.name} revised it.` :
                response === "contest" ? ` ${leader.name} heard the objection and stood by the proposed punishment.` : "";
            const separation = entry.ruling.separatedUntil
                ? ` ${accused.name} and ${victim.name} will have separate duties and be kept apart until Day ${entry.ruling.separatedUntil}.` : "";
            const message = `${description}${objection}${decision} ${leader.name}'s ruling was to ${ClanDiscipline.sentenceLabel(sentence).toLowerCase()}.${separation}`;
            logEvent("discipline", message);
            recordCatEvent("clan_discipline", [accused, leader], { description: message, importance: 4 });
            const reaction = response && recordDisciplineResponse(accused, entry, leader, response);
            const adviceReaction = !response && leader === playerCat() && respondToLeaderAdvice(leader, entry.leaderAdvice, sentence.id);
            if (sentence.id === "prison") ClanIncidents.confine(accused, sentence.days);
            if (sentence.id === "confinement") ClanIncidents.confine(accused, sentence.days, { shortTerm: true });
            if (sentence.id === "exile") exileCat(accused);
            resolveLeadershipVacancy();
            return [message, reaction, adviceReaction].filter(Boolean).join(" ");
        };
        if (playerLeads) {
            const adviser = getCat(entry.leaderAdvice?.catId);
            const suggestion = adviser && entry.leaderAdvice.choiceId === "no_punishment"
                ? ` ${adviser.name} asks the Clan to show mercy and close the case without punishment.`
                : leaderAdviceText(entry.leaderAdvice, sentences);
            disciplineScene("A Clan Hearing", description + (suggestion || " No other eligible Clanmate is available to advise."),
                leader, sentences, finish);
            return true;
        }
        if (accused === playerCat()) {
            disciplineScene("A Clan Hearing", `${description} ${leader.name} intends to ${ClanDiscipline.sentenceLabel(recommended).toLowerCase()}.`,
                accused, [{ id: "apologize", text: "Take responsibility and apologize" },
                    { id: "contest", text: "Ask the leader to reconsider" }, { id: "comply", text: "Accept the proposed sentence" },
                    { id: "refuse", text: "Speak against the proposed sentence" }], response => finish(recommended.id, response));
            return true;
        }
        finish(recommended.id);
        saveGame(false);
        return false;
    }

    function advanceDisciplineResponse() {
        const due = livingCats().filter(cat => cat.discipline?.reviewDay <= state.day &&
            !cat.discipline.response && !(cat.discipline.chores > 0) && cat.rank !== "Prisoner");
        for (const cat of due) {
            const entry = state.discipline?.cases.find(record => record.id === cat.discipline.caseId);
            if (!entry?.ruling) continue;
            const leader = getCat(entry.ruling.leaderId);
            const respond = choice => recordDisciplineResponse(cat, entry, leader, choice);
            if (cat === playerCat()) {
                disciplineScene("After the Ruling", "The Clan has already handed down its sentence. How do you feel about what happened?", cat,
                    [{ id: "apologize", text: "Take responsibility and apologize" }, { id: "comply", text: "Put it behind you" },
                        { id: "refuse", text: "You still resent the ruling" }], respond);
                return true;
            }
            respond();
            saveGame(false);
        }
        return false;
    }

    function reviewLeadership() {
        const leader = currentLeader();
        if (!leader) return false;
        const cats = meetingCats(leader);
        const convener = cats.find(cat => cat.rank === "Deputy") ?? cats.find(cat => cat.rank === "Medicine Cat");
        if (!convener || !ClanDiscipline.deposition(state, leader, cats)) return false;
        const player = playerCat();
        const yes = cats.filter(cat => cat !== player && Leadership.respectToward(cat, leader) < 40 &&
            Relationships.trustToward(cat, leader) < 40).length;
        const finish = vote => {
            if (leader !== currentLeader()) return;
            leader.nextDepositionDay = state.day + 30;
            const deposed = (yes + Number(vote === "remove")) * 2 > cats.length;
            const formerName = leader.name;
            if (deposed) {
                leader.rank = "Warrior";
                delete leader.leaderLives;
                delete leader.leaderDream;
                delete leader.lastLifeLoss;
                if (/star$/i.test(leader.name)) leader.name = `${leader.prefix ?? leader.name.slice(0, -4)}${leader.formerLeaderSuffix ?? pick(NAMES.suffixes)}`;
                resolveLeadershipVacancy();
            }
            const message = deposed ? `${convener.name} called the vote. The Clan removed ${formerName} from leadership.` :
                `${convener.name} called the vote, but the Clan did not have a majority for removing ${formerName}.`;
            logEvent("leadership", message);
            return message;
        };
        if (player && (player === leader || cats.includes(player))) {
            const choices = player === leader ? [{ id: "observe", text: "Hear the result" }] :
                [{ id: "remove", text: "Vote to remove the leader" }, { id: "keep", text: "Vote to keep the leader" }];
            disciplineScene("A Vote on Leadership", `${convener.name} has called the Clan together to consider removing ${leader.name} as leader.`,
                player, choices, finish);
            return true;
        }
        finish();
        saveGame(false);
        return false;
    }

    function advanceDiscipline() {
        if (reviewLeadership() || advanceDisciplineResponse()) return true;
        const leader = currentLeader();
        let entry = disciplineCase(leader);
        while (entry) {
            if (leader === playerCat() && entry.day >= state.day) return false;
            if (hearDisciplineCase(leader, entry)) return true;
            const next = disciplineCase(leader);
            if (next === entry) return false;
            entry = next;
        }
        return false;
    }

    function renderLeaderDuties(player) {
        const panel = $("leaderDuties");
        const leader = currentLeader();
        panel.hidden = !leader;
        if (!leader) return;
        const unrest = state.clanUnrest ?? 0;
        const standing = unrest >= 35 ? "Unsettled" : unrest >= 12 ? "Uneasy" : "Calm";
        const isPlayer = player === leader;
        const canMeet = canLeadMeeting(leader);
        const pendingCase = isPlayer && disciplineCase(leader);
        const delay = isPlayer && leader.leaderLives == null ? moonpoolDelay(leader) : "";
        const button = (action, label, disabled = false, primary = false) =>
            `<button type="button" class="button${primary ? " primary" : ""}" data-leader-action="${action}"${disabled ? " disabled" : ""}>${label}</button>`;
        const summary = `
            <header class="leadership-header">
                <div>
                    <p class="eyebrow" id="leadershipTitle">Leadership</p>
                    <h3 class="leadership-name">${escapeHtml(leader.name)}</h3>
                    <div class="leadership-status">
                        <span class="leadership-badge">${Leadership.lifeLabel(leader)}</span>
                        <span class="leadership-badge" data-standing="${standing.toLowerCase()}">${standing} camp</span>
                    </div>
                </div>
                ${isPlayer ? `<div class="action-row leadership-actions">
                    ${leader.leaderLives == null ? button("moonpool", "Travel to Moonpool Hollow", !!delay, true) : ""}
                    ${leader.leaderDream ? button("dream", "Recall StarClan's dream") : ""}
                    ${button("meeting", "Call a Clan meeting", !canMeet || leader.lastClanMeetingDay === state.day, leader.leaderLives != null)}
                    ${pendingCase ? button("discipline", `Hear case involving ${escapeHtml(getCat(pendingCase.accusedId).name)}`) : ""}
                </div>` : ""}
            </header>
            ${delay ? `<p class="leadership-notice muted">${escapeHtml(delay)}</p>` : ""}`;
        if (!isPlayer) {
            panel.innerHTML = summary;
            return;
        }
        const options = (cats, label = cat => cat.name, selectedId) => cats.map(cat =>
            `<option value="${escapeHtml(cat.id)}"${cat.id === selectedId ? " selected" : ""}>${escapeHtml(label(cat))}</option>`).join("");
        const listeners = meetingCats(leader);
        const { kits, graduates } = leaderCeremonyCandidates();
        const mentors = apprenticeMentors(livingCats());
        const nominees = livingCats().filter(cat => cat.rank === "Medicine Cat" && !queenDutyCats(livingCats()).has(cat));
        const hasCeremony = kits.length || graduates.length;
        const ceremonyAdvice = hasCeremony && leaderCeremonyAdvice(leader, canMeet);
        const ceremonyFields = [
            ...kits.map(kit => {
                const healer = hasMedicineApprenticeSlot() && nominees.find(cat => cat.reservedMedicineKitId === kit.id);
                const preferred = chooseApprenticeMentor(leader, livingCats());
                return healer ? `<p>${escapeHtml(kit.name)} · Medicine training with ${escapeHtml(healer.name)}</p>` :
                    `<div class="leadership-field"><label for="leader-mentor-${escapeHtml(kit.id)}">Mentor for ${escapeHtml(kit.name)}</label>
                    <select id="leader-mentor-${escapeHtml(kit.id)}">${options(mentors, mentorLabel, preferred?.id)}
                    <option value="">${mentors.length ? "Assign a mentor later" : "No mentor available"}</option></select></div>`;
            }),
            ...graduates.map(cat => `<div class="leadership-field"><label for="leader-honor-${escapeHtml(cat.id)}">Honor ${escapeHtml(cat.name)} for</label>
                <select id="leader-honor-${escapeHtml(cat.id)}">
                    <option value="dedication to training">Dedication to training</option>
                    <option value="courage in difficult moments">Courage</option>
                    <option value="care for clanmates">Care for clanmates</option>
                </select></div>`)
        ].join("");

        panel.innerHTML = summary + (hasCeremony || listeners.length >= 2 ? `<div class="leadership-groups">
                ${hasCeremony ? `<section class="leadership-group">
                    <h4>Today's ceremonies</h4>
                    ${ceremonyAdvice ? `<p class="muted">${escapeHtml(ceremonyAdvice.description.trim())}</p>` : ""}
                    <div class="leadership-fields">${ceremonyFields}</div>
                    <div class="action-row">${button("ceremony", "Perform ceremonies", !canMeet, true)}
                    ${button("delegate", "Delegate ceremonies")}</div>
                </section>` : ""}
                ${listeners.length >= 2 ? `<section class="leadership-group">
                    <h4>Mediate between clanmates</h4>
                    <div class="leadership-fields">
                        <div class="leadership-field"><label for="leaderFirstCat">First cat</label>
                            <select id="leaderFirstCat">${options(listeners)}</select></div>
                        <div class="leadership-field"><label for="leaderSecondCat">Second cat</label>
                            <select id="leaderSecondCat">${options(listeners, undefined, listeners[1].id)}</select></div>
                    </div>
                    <div class="action-row">
                        ${button("reconcile", "Bring together", !canMeet)}
                        ${button("separate", "Give them space", !canMeet)}
                    </div>
                </section>` : ""}
            </div>` : "");
    }

    function mediateCats(leader, first, second, action) {
        if (first === second || !meetingCats(leader).includes(first) || !meetingCats(leader).includes(second)) {
            return "Choose two different clanmates for mediation.";
        }
        const key = ClanDiscipline.pairKey(first.id, second.id);
        const mediation = state.leaderMediation ??= {};
        const existing = mediation[key];
        if (existing?.until > state.day) return `These cats need space until Day ${existing.until}.`;

        const changes = [[first, second], [second, first]].map(([cat, other]) => {
            const bond = relationship(cat, other);
            const guarded = ["wary", "stubborn"].some(trait => [cat.personality, cat.secondaryPersonality].includes(trait));
            const change = Leadership.mediationChange(action, bond, Relationships.trustToward(cat, leader),
                Leadership.respectToward(cat, leader), guarded);
            if (!change) {
                Relationships.adjustTrust(cat, leader, -3);
                Leadership.changeUnrest(state, 3);
            }
            return { value: bond + change, change, cat };
        });
        Relationships.setRelationship(first, second, changes[0].value, changes[1].value);
        mediation[key] = { until: state.day + 7, separate: action === "separate" && changes.some(entry => entry.change) };
        const opening = action === "reconcile" ? `${leader.name} heard both cats out and invited them to work together.` :
            `${leader.name} asked ${first.name} and ${second.name} to give each other space and arranged separate duties.`;
        const reactions = changes.map(({ cat, change }) => change > 0 ? `${cat.name} agreed to try again.` :
            change < 0 ? `${cat.name} welcomed the distance.` : `${cat.name} resented the interference.`);
        if (changes.every(entry => entry.change)) Leadership.changeUnrest(state, -4);
        const description = [opening, ...reactions].join(" ");
        recordCatEvent("leader_mediation", [leader, first, second], { description, importance: 3 });
        logEvent("leadership", description);
        return description;
    }

    function separatePatrolDuties(team, player) {
        const ordered = team.includes(player) ? [player, ...team.filter(cat => cat !== player)] : team;
        const patrol = [];
        for (const cat of ordered) {
            const needsSpace = patrol.some(other => ClanDiscipline.separated(state, cat, other));
            if (!needsSpace) patrol.push(cat);
        }
        return patrol;
    }

    function declineVoluntaryPatrol(leader, patrol, healer) {
        if ((state.clanUnrest ?? 0) < 20 || state.prey < expectedMeals() || patrol.length < 2 ||
            leader.lastPatrolRefusalDay === state.day) return "";
        const dissenter = patrol.find(cat => cat !== leader && cat !== healer &&
            (Leadership.respectToward(cat, leader) < 35 || Relationships.trustToward(cat, leader) < 35));
        if (!dissenter || !chance(.30)) return "";
        leader.lastPatrolRefusalDay = state.day;
        patrol.splice(patrol.indexOf(dissenter), 1);
        const message = `${dissenter.name} declined ${leader.name}'s voluntary hunting patrol.`;
        logEvent("leadership", message);
        return message;
    }

    function callClanMeeting(leader) {
        const grievance = leaderGrievance(leader);
        const betrayal = leader.moonpoolRefusal && exposedBetrayal(leader);
        const cat = grievance && getCat(grievance.catId);
        const choices = [];
        if (cat) choices.push({ id: "explain", text: "Hear the concern and explain your decision" });
        if (grievance?.apprenticeId) choices.push({ id: "revise", text: "Reconsider the mentor assignment" });
        if (betrayal) choices.push({ id: "amends", text: "Acknowledge the betrayal and agree to make amends" });
        if (leader.leaderDream) choices.push({ id: "dream", text: "Share the StarClan dream" });
        choices.push({ id: "news", text: "Share camp news" }, { id: "later", text: "End the meeting" });
        const description = cat ? `${cat.name} wants to speak about ${grievance.topic}.` :
            `${leader.name} called the Clan together to hear what was on their minds.`;
        leaderScene("Clan Meeting", description, leader, choices, choice => {
            leader.lastClanMeetingDay = state.day;
            if (choice === "dream") return resolveLeaderDream(leader, true);
            if (choice === "amends") {
                (leader.leadershipAmends ??= []).push(betrayal.id);
                for (const listener of meetingCats(leader)) Relationships.adjustTrust(listener, leader, 3);
                const message = `${leader.name} acknowledged the harm done to ${betrayal.patientName} and agreed to make amends before the Clan. StarClan may hear another appeal.`;
                logEvent("leadership", message);
                Leadership.changeUnrest(state, -6);
                return message;
            }
            if (choice === "explain" || choice === "revise") {
                if (choice === "revise") {
                    const apprentice = getCat(grievance.apprenticeId);
                    const replacement = apprentice && chooseApprenticeMentor(leader, livingCats(),
                        candidate => candidate.id !== apprentice.mentorId);
                    if (!replacement || apprentice.rank !== "Apprentice" || apprentice.medicineTrack) {
                        return "There is no suitable replacement mentor right now.";
                    }
                    apprentice.mentorId = replacement.id;
                    logEvent("training", `${replacement.name} took over ${apprentice.name}'s training after the meeting.`);
                }
                state.leaderGrievances = state.leaderGrievances.filter(entry => entry !== grievance);
                return recordLeaderObjection(leader, grievance, grievance.topic, choice);
            }
            const message = choice === "news" ? `${leader.name} shared camp news with the Clan. ${mealForecastText()}.` :
                `${leader.name} called a Clan meeting, then dismissed the Clan.`;
            logEvent("leadership", message);
            return message;
        });
    }

    function performLeaderCeremonies(leader, delegate = false) {
        const { kits, graduates } = leaderCeremonyCandidates();
        if (!kits.length && !graduates.length) return;
        const cats = livingCats();
        const deputy = cats.find(cat => cat.rank === "Deputy" && !cat.quarantined && cat.health > 20);
        const speaker = delegate ? deputy ?? cats.find(cat => cat.rank === "Warrior" &&
            !cat.quarantined && cat.health > 20) ?? null : leader;
        const promotions = [];
        for (const kit of kits) {
            const choice = delegate ? undefined : $(`leader-mentor-${kit.id}`)?.value;
            const mentor = getCat(choice);
            const concern = mentor ? clamp(mentorWorkload(mentor) * .6, 0, 1) : 0;
            promoteKit(kit, promotions, choice);
            if (concern && !kit.medicineTrack) {
                const objection = decisionObjection(leader, [mentor], concern);
                if (objection) recordLeaderObjection(leader, objection, `${kit.name}'s mentor assignment`,
                    "stand", { apprenticeId: kit.id });
            }
        }
        recordApprenticeCeremony(promotions, speaker);
        for (const apprentice of graduates) {
            const honor = delegate ? undefined : $(`leader-honor-${apprentice.id}`)?.value;
            graduateApprentice(apprentice, [], { speaker, honor });
        }
        return speaker ? `${speaker.name} led the Clan ceremonies.` : "The Clan gathered for the scheduled ceremonies.";
    }

    function leaderCeremonyAdvice(leader, canMeet) {
        const choices = [{ id: "delegate", text: "Delegate ceremonies" }];
        if (canMeet) choices.unshift({ id: "ceremony", text: "Perform ceremonies" });
        const advice = dailyLeaderAdvice(leader, "ceremonies", choices);
        if (advice) return { advice, description: leaderAdviceText(advice, choices) };
    }

    function handleLeaderAction(event) {
        const action = event.target.closest("[data-leader-action]")?.dataset.leaderAction;
        const leader = playerCat();
        if (!action || leader?.rank !== "Leader" || !$("questCard").hidden) return;
        const canMeet = canLeadMeeting(leader);
        let message;
        if (action === "moonpool") message = moonpoolVisit(leader, true);
        if (action === "dream" && leader.leaderDream) {
            const choices = [
                { id: "private", text: "Keep the dream private" },
                { id: "later", text: "Wait for more signs" }
            ];
            if (canMeet && leader.lastClanMeetingDay !== state.day) {
                choices.unshift({ id: "share", text: "Call a meeting and share the dream" });
            }
            leaderScene("A Dream from StarClan", leader.leaderDream.description, leader, choices, choice =>
                choice === "later" ? undefined : resolveLeaderDream(leader, choice === "share"));
        }
        if (action === "meeting" && canMeet && leader.lastClanMeetingDay !== state.day) callClanMeeting(leader);
        if (action === "discipline") {
            const entry = disciplineCase(leader);
            if (entry) hearDisciplineCase(leader, entry);
        }
        if (action === "delegate" || (action === "ceremony" && canMeet)) {
            const advice = leaderCeremonyAdvice(leader, canMeet)?.advice;
            message = performLeaderCeremonies(leader, action === "delegate");
            if (message && advice) message = [message, respondToLeaderAdvice(leader, advice, action)].filter(Boolean).join(" ");
            showApprenticeCeremony();
        }
        if (canMeet && (action === "reconcile" || action === "separate")) {
            const first = getCat($("leaderFirstCat").value);
            const second = getCat($("leaderSecondCat").value);
            message = mediateCats(leader, first, second, action);
        }
        saveGame(false);
        render();
        if (message) showNotice(message);
    }

    function advanceLeadership() {
        const leader = currentLeader();
        state.leaderGrievances = (state.leaderGrievances ?? []).filter(entry =>
            entry.leaderId === leader?.id && getCat(entry.catId) && state.day - entry.day <= 15);
        for (const [pair, mediation] of Object.entries(state.leaderMediation ?? {})) {
            if (state.day >= mediation.until) delete state.leaderMediation[pair];
        }
        if (!state.leaderGrievances.length) Leadership.changeUnrest(state, -2);
        if (!leader || leader === playerCat()) return;
        if (state.day > (leader.leaderChosenDay ?? 0) && leader.leaderLives == null) moonpoolVisit(leader);
        const grievance = leaderGrievance(leader);
        if (grievance && state.day - grievance.day >= 3 && canLeadMeeting(leader)) {
            recordLeaderObjection(leader, grievance, grievance.topic, "explain");
            state.leaderGrievances = state.leaderGrievances.filter(entry => entry !== grievance);
        }
    }

    function appointmentScore(chooser, warrior) {
        return overallSkill(warrior) * 10 + (warrior.respect ?? 50) +
            (warrior.trust ?? 50) + (relationship(chooser, warrior) + 100) / 2;
    }

    function preferredWarrior(chooser, warriors) {
        return warriors.reduce((best, warrior) =>
            !best || appointmentScore(chooser, warrior) > appointmentScore(chooser, best) ? warrior : best, null);
    }

    function renderDeputyAppointment(leader) {
        const panel = $("deputyAppointment");
        panel.hidden = leader?.rank !== "Leader" || livingCats().some(cat => cat.rank === "Deputy");
        if (panel.hidden) return;

        const candidates = deputyCandidates(leader);
        $("deputyControls").hidden = !candidates.length;
        $("noDeputyCandidates").hidden = Boolean(candidates.length);
        $("deputyCandidate").innerHTML = candidates.map(cat =>
            `<option value="${escapeHtml(cat.id)}">${escapeHtml(mentorLabel(cat))}</option>`).join("");
        const choices = candidates.map(cat => ({ id: cat.id, text: `Appoint ${cat.name}` }));
        const advice = deputyAdvice(leader, choices);
        $("deputyAdvice").textContent = leaderAdviceText(advice, choices).trim();
        $("deputyAdvice").hidden = !$("deputyAdvice").textContent;
        $("appointDeputyBtn").disabled = !canLeadMeeting(leader);
    }

    function deputyAdvice(leader, choices) {
        leader.deputyAdvice = getLeaderAdvice(leader, choices, leader.deputyAdvice);
        return leader.deputyAdvice;
    }

    function appointDeputy(leader, warrior) {
        const candidates = deputyCandidates(leader);
        if (!candidates.includes(warrior)) return;
        const selectedScore = appointmentScore(leader, warrior);
        const contender = candidates.filter(cat => cat !== warrior && !Relationships.enmityWith(cat, warrior) &&
            (cat.personality === "ambitious" || appointmentScore(leader, cat) >= selectedScore - 20))
            .sort((a, b) => Relationships.rivalryDrive(b) - Relationships.rivalryDrive(a) ||
                appointmentScore(leader, b) - appointmentScore(leader, a))[0];
        warrior.rank = "Deputy";
        delete leader.deputyAdvice;
        const message = `${leader.name} appointed ${warrior.name} as the clan's new deputy.`;
        logEvent("rank", message);
        if (contender && chance(Relationships.rivalryDrive(contender)) &&
            Relationships.startRivalry(contender, warrior, "deputy_appointment", warrior.id, state.day)) {
            recordCatEvent("deputy_rivalry", [contender, warrior], {
                description: `${contender.name} had hoped to be chosen as deputy. After ${warrior.name}'s appointment, ${contender.name} vowed to make the Clan take notice.`,
                importance: 3, logToChronicle: true
            });
        }
        return message;
    }

    function chooseDeputy(leader, warrior) {
        if (!canLeadMeeting(leader) || !deputyCandidates(leader).includes(warrior)) return;
        const candidates = deputyCandidates(leader);
        const preferred = preferredWarrior(leader, candidates);
        const concern = preferred === warrior ? 0 :
            clamp((appointmentScore(leader, preferred) - appointmentScore(leader, warrior)) / 45, 0, 1);
        const objection = decisionObjection(leader, meetingCats(leader).filter(cat => cat !== warrior), concern);
        const choices = candidates.map(cat => ({ id: cat.id, text: `Appoint ${cat.name}` }));
        const advice = leader === playerCat() ? deputyAdvice(leader, choices) : null;
        const finish = choice => {
            const appointment = choice === "revise" ? "" : appointDeputy(leader, warrior);
            const response = objection && (appointment || choice === "revise") ?
                recordLeaderObjection(leader, objection, "the deputy appointment", choice) : "";
            const adviceReaction = appointment && respondToLeaderAdvice(leader, advice, warrior.id);
            return [appointment, response, adviceReaction].filter(Boolean).join(" ");
        };
        if (!objection) return finish("stand");
        const objector = getCat(objection.catId);
        leaderScene("Choosing a Deputy", `${objector.name} questioned ${leader.name}'s ${objection.reason} about making ${warrior.name} deputy.` +
            leaderAdviceText(advice, choices), leader, [
            { id: "explain", text: "Explain the choice and appoint the deputy" },
            { id: "revise", text: "Reconsider the nomination" },
            { id: "stand", text: "Stand firm and appoint the deputy" }
        ], finish, false);
    }

    function medicineRank(cat) {
        return cat?.rank === "Medicine Cat" || (cat?.rank === "Apprentice" && cat.medicineTrack);
    }

    function renderLeaderAppointment(chooser) {
        const panel = $("leaderAppointment");
        const cats = livingCats();
        panel.hidden = !medicineRank(chooser) || cats.some(cat => ["Leader", "Deputy"].includes(cat.rank));
        if (panel.hidden) return;

        const candidates = eligibleWarriors(cats);
        $("leaderControls").hidden = !candidates.length;
        $("noLeaderCandidates").hidden = Boolean(candidates.length);
        $("leaderCandidate").innerHTML = candidates.map(cat =>
            `<option value="${escapeHtml(cat.id)}">${escapeHtml(cat.name)}</option>`).join("");
    }

    function installLeader(cat) {
        const formerName = cat.name;
        if (cat.prefix && formerName.startsWith(cat.prefix) && !formerName.endsWith("star")) {
            cat.formerLeaderSuffix = formerName.slice(cat.prefix.length);
        }
        cat.rank = "Leader";
        cat.leaderChosenDay = state.day;
        if (cat.prefix) cat.name = `${cat.prefix}star`;
        return cat.name === formerName ? "" : ` and took the name ${cat.name}`;
    }

    function appointLeader(chooser, warrior) {
        const cats = livingCats();
        if (!chooser?.alive || !medicineRank(chooser) ||
            cats.some(cat => ["Leader", "Deputy"].includes(cat.rank)) ||
            !eligibleWarriors(cats).includes(warrior)) return;

        const formerName = warrior.name;
        const newName = installLeader(warrior);
        const message = `${chooser.name} chose ${formerName} as the clan's leader. ${formerName} accepted${newName}.`;
        logEvent("rank", message);
        return message;
    }

    function resolveLeadershipVacancy() {
        if (state.borderRecovery?.choosePov) return;
        const cats = livingCats();
        if (cats.some(cat => cat.rank === "Leader")) return;
        const deputy = cats.find(cat => cat.rank === "Deputy");
        if (deputy) {
            const formerName = deputy.name;
            const newName = installLeader(deputy);
            logEvent("rank", `${formerName} succeeded the former leader${newName}.`);
            return deputy;
        }

        if (medicineRank(playerCat())) return;
        const chooser = cats.find(cat => cat.rank === "Medicine Cat") || cats.find(medicineRank);
        if (!chooser) return;
        const warrior = preferredWarrior(chooser, eligibleWarriors(cats));
        if (warrior && appointLeader(chooser, warrior)) return warrior;
    }

    function apprenticeMentors(cats) {
        const nursery = queenDutyCats(cats);
        return cats.filter(cat => ["Warrior", "Deputy", "Leader"].includes(cat.rank) &&
            cat.age >= 12 && cat.health > 20 && !cat.quarantined && !nursery.has(cat));
    }

    function chooseApprenticeMentor(leader, cats, canMentor = () => true) {
        const mentors = apprenticeMentors(cats).filter(canMentor);
        const score = mentor => overallSkill(mentor) * 4 + relationship(leader, mentor) / 5 -
            mentorWorkload(mentor, cats) * 100;
        return mentors.reduce((best, candidate) => !best || score(candidate) > score(best) ? candidate : best, null);
    }

    function canResumeMentoring(mentor, apprentice, cats, nursery) {
        if (!mentor || mentor.age < 12 || mentor.health <= 20 || mentor.quarantined || nursery.has(mentor)) return false;
        if (!apprentice.medicineTrack) return ["Warrior", "Deputy", "Leader", "Elder"].includes(mentor.rank);
        return mentor.rank === "Medicine Cat" && !reservedMedicineKit(mentor) &&
            !cats.some(cat => cat !== apprentice && cat.rank === "Apprentice" && cat.mentorId === mentor.id);
    }

    function updateNurseryMentorships(cats, nursery) {
        const leader = cats.find(cat => cat.rank === "Leader") ?? cats.find(cat => cat.rank === "Deputy");
        for (const apprentice of cats.filter(cat => cat.rank === "Apprentice")) {
            const mentor = getCat(apprentice.mentorId);
            if (mentor && nursery.has(mentor)) {
                const oldAssignment = apprentice.nurseryMentorship;
                if (!getCat(oldAssignment?.originalMentorId)) {
                    apprentice.nurseryMentorship = { originalMentorId: mentor.id };
                }
                delete apprentice.mentorId;
                const text = `${mentor.name} stepped away from training ${apprentice.name} to care for kits in the nursery.`;
                recordCatEvent("mentor_nursery_leave", [mentor, apprentice], { description: text, importance: 3 });
                logEvent("training", text);
            }

            const assignment = apprentice.nurseryMentorship;
            if (!assignment) continue;
            const original = getCat(assignment.originalMentorId);
            if (!getCat(apprentice.mentorId)) {
                const canReplace = cat => cat !== original && canResumeMentoring(cat, apprentice, cats, nursery);
                const replacement = apprentice.medicineTrack ? cats.find(canReplace) :
                    chooseApprenticeMentor(leader, cats, canReplace) ??
                    cats.find(cat => cat.rank === "Elder" && canReplace(cat));
                if (replacement) {
                    apprentice.mentorId = replacement.id;
                    const text = `${replacement.name} took over ${apprentice.name}'s training${original ? ` during ${original.name}'s nursery leave` : ""}.`;
                    recordCatEvent("mentor_nursery_reassigned", [apprentice, original, replacement],
                        { description: text, importance: 3 });
                    logEvent("training", text);
                }
            }
            if (!original || apprentice.mentorId === original.id) delete apprentice.nurseryMentorship;
        }
    }

    function nurseryMentorReturn(apprentice, cats, nursery) {
        const assignment = apprentice.nurseryMentorship;
        if (apprentice.rank !== "Apprentice" || apprentice.quarantined || !assignment) return null;
        const original = getCat(assignment.originalMentorId);
        if (!canResumeMentoring(original, apprentice, cats, nursery) || apprentice.mentorId === original.id) return null;
        return { apprentice, original, current: getCat(apprentice.mentorId), assignment };
    }

    function nurseryMentorRequest(first, second) {
        const apprentice = first.nurseryMentorship ? first : second;
        const cats = livingCats();
        const reunion = nurseryMentorReturn(apprentice, cats, queenDutyCats(cats));
        const other = apprentice === first ? second : first;
        return reunion && reunion.original === other && !reunion.assignment.requesterId;
    }

    function nurseryMentorPreference({ apprentice, original, current }) {
        const oldBond = relationship(apprentice, original);
        const newBond = current ? relationship(apprentice, current) : 0;
        let score = 12 + (oldBond - newBond) * .65 + (Relationships.trustToward(apprentice, original) - 50) * .3;
        if (!current) score += 25;
        if (apprentice.personality === "wary" && current) score += oldBond >= 55 ? 12 : -28;
        if (apprentice.personality === "loyal" && oldBond >= 35) score += 14;
        if (apprentice.personality === "ambitious" && current) {
            const skills = apprenticeLessonSkills(apprentice);
            const advantage = skills.reduce((total, skill) => total +
                CatConditions.skill(original, skill) - CatConditions.skill(current, skill), 0) / skills.length;
            score += advantage * 9;
        }
        return score;
    }

    function acceptNurseryMentorRequest(reunion, requester) {
        const { apprentice, original } = reunion;
        const score = requester === original ? nurseryMentorPreference(reunion) :
            22 + relationship(original, apprentice) * .55 +
            (["gentle", "patient", "loyal"].includes(original.personality) ? 15 : 0);
        return chance(clamp((45 + score) / 100, .05, .95));
    }

    function settleNurseryMentorRequest(reunion, requester, accepted) {
        const { apprentice, original, current } = reunion;
        const apprenticeAsked = requester === apprentice;
        const request = apprenticeAsked ? `${apprentice.name} asked to train with ${original.name} again.` :
            `${original.name} asked ${apprentice.name} to resume their training together.`;
        const response = accepted ? `${apprentice.name} and ${original.name} agreed to pick up where they left off.` :
            apprenticeAsked ? `${original.name} encouraged ${apprentice.name} to continue with ${current?.name ?? "a new mentor"}.` :
                `${apprentice.name} chose to ${current ? `stay with ${current.name}` : "wait for another mentor"}.`;
        let requesterReaction = "";
        if (accepted) {
            apprentice.mentorId = original.id;
            Relationships.setRelationship(apprentice, original,
                relationship(apprentice, original) + 3, relationship(original, apprentice) + 3);
        } else if (apprenticeAsked) {
            requesterReaction = `${apprentice.name} was disappointed, then went back to the apprentices’ den.`;
        } else {
            requesterReaction = ["gentle", "patient"].includes(original.personality)
                ? `${original.name} respected the choice and offered to help if asked.`
                : `${original.name} was disappointed but left the decision with the apprentice.`;
        }

        let reaction = "";
        if (current) {
            if (["proud", "ambitious"].includes(current.personality) && (accepted || apprenticeAsked)) {
                Relationships.setRelationship(current, apprentice,
                    relationship(current, apprentice) - (accepted ? 6 : 3), relationship(apprentice, current));
                reaction = `${current.name} took ${accepted ? "the transfer" : "the request"} as a slight after putting so much effort into ${apprentice.name}'s training.`;
            } else if (["gentle", "patient"].includes(current.personality)) {
                reaction = `${current.name} understood why the question came up and ${accepted ? "wished the pair well" : "offered to keep working with the apprentice"}.`;
            } else {
                reaction = `${current.name} ${accepted ? "said goodbye to the apprentice at the training hollow" : "said they would pick up the next lesson as planned"}.`;
            }
        }
        delete apprentice.nurseryMentorship;
        const description = [request, response, requesterReaction, reaction].filter(Boolean).join(" ");
        recordCatEvent("mentor_nursery_return", [apprentice, original, current], { description, importance: 3 });
        logEvent("training", description);
        return description;
    }

    function resolveNurseryMentorRequest(first, second) {
        if (!nurseryMentorRequest(first, second)) return "That mentor change isn’t available right now.";
        const cats = livingCats();
        const apprentice = first.nurseryMentorship ? first : second;
        const reunion = nurseryMentorReturn(apprentice, cats, queenDutyCats(cats));
        return settleNurseryMentorRequest(reunion, first, acceptNurseryMentorRequest(reunion, first));
    }

    function advanceNurseryMentorRequests() {
        const cats = livingCats();
        const nursery = queenDutyCats(cats);
        const notices = [];
        for (const apprentice of cats) {
            const reunion = nurseryMentorReturn(apprentice, cats, nursery);
            if (!reunion || reunion.assignment.requesterId) continue;
            const { original, current, assignment } = reunion;
            const initiators = [
                ...(original.id !== state.playerCatId ? [original] : []),
                ...(apprentice.id !== state.playerCatId && nurseryMentorPreference(reunion) >= 0 ? [apprentice] : [])
            ];
            if (!initiators.length || !chance(.18)) continue;
            const requester = pick(initiators);
            const recipient = requester === original ? apprentice : original;
            if (recipient.id === state.playerCatId) {
                assignment.requesterId = requester.id;
            } else {
                const description = settleNurseryMentorRequest(reunion, requester, acceptNurseryMentorRequest(reunion, requester));
                if (current?.id === state.playerCatId) notices.push(description);
            }
        }
        return notices;
    }

    function showNurseryMentorRequest() {
        const cats = livingCats();
        const nursery = queenDutyCats(cats);
        for (const apprentice of cats) {
            const assignment = apprentice.nurseryMentorship;
            if (!assignment?.requesterId) continue;
            const reunion = nurseryMentorReturn(apprentice, cats, nursery);
            if (!reunion) {
                delete assignment.requesterId;
                continue;
            }
            const { original, current } = reunion;
            const mentorAsked = assignment.requesterId === original.id;
            const requester = mentorAsked ? original : apprentice;
            const recipient = mentorAsked ? apprentice : original;
            if (recipient.id !== state.playerCatId) {
                settleNurseryMentorRequest(reunion, requester, acceptNurseryMentorRequest(reunion, requester));
                continue;
            }
            const asked = mentorAsked ? `“I’ve finished up my duties in the nursery. Would you like to train with me again?”` :
                `“Now that you’re back from the nursery, would you take me on as an apprentice again again?”`;
            const description = `${requester.name} approaches ${recipient.name}. ${asked}${current ? ` ${current.name} has been training ${apprentice.name} in the meantime.` : ""}`;
            StoryEvents.showStoryEvent({
                title: "A Mentor Returns", description, decisionMaker: "recipient",
                choices: [
                    { id: "return", text: "Resume training together" },
                    { id: "decline", text: current ? `Keep training with ${current.name}` : "Decline the request" }
                ]
            }, { recipient }, choice => {
                const outcome = settleNurseryMentorRequest(reunion, requester, choice.id === "return");
                saveGame(false);
                render();
                showNotice(outcome);
            });
            return true;
        }
        return false;
    }

    function runNpcLeaderDay(shortHunter) {
        if (state.campRestDay === state.day) return [];
        const leader = livingCats().find(cat => cat.rank === "Leader");
        if (!leader || leader.id === state.playerCatId) return [];

        const deputy = preferredWarrior(leader, deputyCandidates(leader));
        if (deputy) {
            const objection = decisionObjection(leader, meetingCats(leader).filter(cat => cat !== deputy), 0);
            appointDeputy(leader, deputy);
            if (objection) recordLeaderObjection(leader, objection, "the deputy appointment",
                leader.personality === "stubborn" ? "stand" : "explain");
        }
        if (leader.quarantined || leader.health <= 20) return [];

        const cats = livingCats();
        const apprentices = cats.filter(cat => cat.rank === "Apprentice");
        for (const apprentice of apprentices) {
            if (apprentice.quarantined || apprentice.medicineTrack || apprentice.nurseryMentorship ||
                getCat(apprentice.mentorId)) continue;
            const mentor = chooseApprenticeMentor(leader, cats);
            if (!mentor) break;
            apprentice.mentorId = mentor.id;
            logEvent("training", `${leader.name} assigned ${mentor.name} to mentor ${apprentice.name}.`);
        }

        const location = LOCATIONS.find(loc => loc.id === "pinewood");
        const candidates = patrolCandidates(location, cats.filter(cat => cat.id !== state.playerCatId && cat !== shortHunter &&
            ["Leader", "Deputy", "Warrior", "Queen", "Apprentice"].includes(cat.rank) && !NPC.prefersCamp(cat)));
        const team = ClanPatrols.selectTeam(location, candidates, null, undefined, ClanSocial.patrolPreference, canPatrol);
        const patrol = separatePatrolDuties(ClanSocial.givePatrolRelief(leader, team, candidates.filter(canPatrol)));
        declineVoluntaryPatrol(leader, patrol);
        if (patrol.length) {
            logEvent("patrol", `${leader.name} sent ${patrol.map(cat => cat.name).join(", ")} to hunt at ${location.name}.`);
            resolvePatrol(location, patrol);
            handlePatrolConflict(patrol);
        }
        // An excused cat rests for the day in place of taking an individual activity.
        return [...new Set([...team, ...patrol])];
    }
    function trainPlayer() {
        const c = playerCat();
        if (!c) return;
        if (c.quarantined) {
            showNotice("Rest in the medicine cat's den until your quarantine ends.");
            return;
        }

        if (c.energy < 12) {
            showNotice(`${c.name} is too tired to train. Rest first.`);
            return;
        }

        const duty = CatConditions.duty(c, state.day);
        if (duty === "rest") {
            showNotice(`${c.name} needs more rest before practicing.`);
            return;
        }
        const skills = ["hunting", "fighting", "stealth", "agility", "stamina", "swimming"];
        const goal = ApprenticeExams.practiceGoal(c, state.day);
        const goalSkill = goal?.completedDay == null ? goal?.skill : null;
        const safeToTrain = skill => (duty === "full" || canPracticeInCamp(skill)) &&
            (skill !== "swimming" || !riverHasHighWater());
        const focus = [goalSkill, ...SensoryAccess.retrainingSkills(c), MedicineExams.trainingFocus(c), ApprenticeExams.trainingFocus(c)]
            .find(skill => skill && safeToTrain(skill));
        const skill = focus ?? pick(skills.filter(safeToTrain));

        c.skills[skill] = clamp((c.skills[skill] ?? 1) + 1, 0, 10);
        c.experience += 2;
        c.energy = clamp(c.energy - 12, 0, 100);
        c.hunger = clamp(c.hunger + 8, 0, 100);

        const text = `${c.name} practiced ${skill} and improved to ${c.skills[skill]}/10.`;

        c.notes.push(text);
        logEvent("training", text);
        recordExamPractice(c, skill);
        showNotice(text);
        render();
    }

    function talkedToClanmateToday(cat, clanmate) {
        const conversations = state.playerConversations;
        return conversations?.day === state.day && conversations.pairs.some(([first, second]) =>
            (first === cat.id && second === clanmate.id) || (first === clanmate.id && second === cat.id));
    }

    function chooseClanmate() {
        const cat = playerCat();
        if (!cat || !$("questCard").hidden) return;
        if (cat.quarantined) {
            showNotice("Rest in the medicine cat's den until your quarantine ends.");
            return;
        }
        const clanmates = livingCats().filter(other => other !== cat && !other.quarantined);
        const available = clanmates.filter(other => !talkedToClanmateToday(cat, other));
        if (!available.length) {
            showNotice(clanmates.length ? "You've already talked to every available clanmate today." :
                "No clanmates are available to talk right now.");
            return;
        }

        const choices = $("clanmateChoice");
        choices.replaceChildren();
        available.sort((first, second) => first.name.localeCompare(second.name));
        for (const other of available) {
            const option = document.createElement("option");
            option.value = other.id;
            option.textContent = `${other.name} · ${other.rank}`;
            choices.appendChild(option);
        }
        $("clanmatePicker").showModal();
    }

    function spendTimeTogether(cat, other, activity) {
        if (activity === "practice") {
            if (CatConditions.duty(cat, state.day) !== "full" || CatConditions.duty(other, state.day) !== "full") {
                return "They traded practice tips while resting in camp.";
            }
            const skill = cat.skills.hunting ?? 1;
            cat.skills.hunting = Math.min(10, skill + 1);
            cat.experience += 2;
            cat.energy -= 12;
            other.energy -= 8;
            return skill < 10 ? `${cat.name}'s hunting skill rose to ${cat.skills.hunting}/10.` :
                `${cat.name} and ${other.name} finished practicing their stalking.`;
        }
        if (activity === "prey") {
            state.prey--;
            cat.hunger = Math.max(0, cat.hunger - 20);
            other.hunger = Math.max(0, other.hunger - 20);
            return `${cat.name} and ${other.name} shared one portion of prey.`;
        }
        cat.energy -= 4;
        other.energy -= 4;
        return `${cat.name} and ${other.name} batted a moss ball across camp.`;
    }

    const CAMP_APPRENTICE_TASKS = {
        bedding: { label: "Refresh the bedding", work: "replaced the old moss with fresh bedding" },
        prey: { label: "Tidy the fresh-kill pile", work: "sorted the fresh-kill pile and cleared away old scraps" },
        herbs: { label: "Sort the herb stores", work: "sorted the dried herbs in the medicine cat's den" }
    };

    function apprenticeLessonSkills(apprentice) {
        if (apprentice.medicineTrack) return ["healing"];
        const skills = ["hunting", "climbing", "fighting"];
        if (LOCATIONS.some(loc => loc.id === "river")) skills.push("swimming");
        return skills;
    }

    function mentorConversation(player, clanmate) {
        const playerIsApprentice = player.rank === "Apprentice" && player.mentorId === clanmate.id;
        const [apprentice, mentor] = playerIsApprentice ? [player, clanmate] : [clanmate, player];
        if (apprentice.rank !== "Apprentice" || apprentice.mentorId !== mentor.id || queenDutyCats(livingCats()).has(mentor) ||
            !apprentice.alive || !mentor.alive || apprentice.quarantined || mentor.quarantined ||
            !(apprentice.medicineTrack ? mentor.rank === "Medicine Cat" :
                ["Warrior", "Elder", "Deputy", "Leader"].includes(mentor.rank))) return null;

        const canWork = apprentice.health > 20 && apprentice.energy >= 8 && CatConditions.duty(apprentice, state.day) !== "rest";
        const canTrainOutside = state.campRestDay !== state.day && canPatrol(apprentice) && canPatrol(mentor);
        const skills = apprenticeLessonSkills(apprentice);
        if (apprentice.medicineTrack) skills.push("hunting");
        const teachable = skills.filter(skill => {
            const available = skill === "healing"
                ? canWork && CatConditions.duty(mentor, state.day) !== "rest" && apprentice.energy >= 15 && mentor.energy >= 8
                : canTrainOutside && (skill !== "swimming" || !riverHasHighWater());
            return available && (apprentice.skills[skill] ?? 0) < 10 &&
                CatConditions.skill(mentor, skill) > (apprentice.skills[skill] ?? 0);
        });
        const tasks = canWork ? ["bedding", apprentice.medicineTrack ? "herbs" : "prey"] : [];
        return {
            apprentice, mentor, playerIsApprentice, skills: teachable,
            tasks: tasks.map(id => ({ id, label: CAMP_APPRENTICE_TASKS[id].label }))
        };
    }

    function chooseMentorResponse(mentor, apprentice, skills, tasks) {
        if (apprentice.health <= 20 || apprentice.energy < 15) return "rest";
        const weights = {
            ambitious: [75, 20, 5], bold: [70, 20, 10], proud: [50, 40, 10],
            stubborn: [45, 45, 10], helpful: [55, 30, 15], loyal: [60, 25, 15],
            playful: [65, 20, 15], curious: [65, 25, 10], observant: [50, 30, 20],
            gentle: [45, 15, 40], patient: [50, 15, 35], wary: [35, 30, 35]
        };
        const primary = weights[mentor.personality] ?? [55, 25, 20];
        const secondary = weights[mentor.secondaryPersonality];
        const [training, chores, rest] = secondary
            ? primary.map((weight, index) => weight * 3 + secondary[index])
            : primary;
        const trainWeight = skills.length ? training : 0;
        const choreWeight = tasks.length ? chores : 0;
        const roll = rand(1, trainWeight + choreWeight + rest);
        if (roll <= trainWeight) return "train";
        return roll <= trainWeight + choreWeight ? "task" : "rest";
    }

    function resolveMentorConversation(player, clanmate, request) {
        const pair = mentorConversation(player, clanmate);
        if (!pair) return "You can’t meet for a lesson right now.";
        const { apprentice, mentor, playerIsApprentice, skills, tasks } = pair;
        const action = playerIsApprentice ? chooseMentorResponse(mentor, apprentice, skills, tasks) : request.action;
        let text;
        if (action === "train") {
            const focus = MedicineExams.trainingFocus(apprentice) ?? ApprenticeExams.trainingFocus(apprentice);
            const skill = playerIsApprentice ? (skills.includes(focus) ? focus : pick(skills)) : request.skill;
            if (!skills.includes(skill)) return "That lesson isn’t available today.";
            const lesson = holdApprenticeLesson(mentor, apprentice, skill);
            const setting = skill === "healing" ? "in the medicine cat's den" : "outside of camp";
            const lead = playerIsApprentice ? `“All right. Let’s work on ${skill} ${setting}.”` :
                `${mentor.name} took ${apprentice.name} for a lesson ${setting}.`;
            text = `${lead} ${lesson}`;
        } else {
            if (action === "task") {
                const taskId = playerIsApprentice ? pick(tasks)?.id : request.task;
                if (!tasks.some(task => task.id === taskId)) return "That task isn’t available today.";
                const task = CAMP_APPRENTICE_TASKS[taskId];
                apprentice.energy -= 4;
                apprentice.experience += 1;
                const assignment = playerIsApprentice ? `“${task.label}. We’ll train another time.”` :
                    `${mentor.name} gave ${apprentice.name} a task in camp.`;
                text = `${assignment} ${apprentice.name} ${task.work}.`;
            } else {
                apprentice.energy = clamp(apprentice.energy + 12, 0, 100);
                text = `“You can take the day off from training today. Go rest,” ${mentor.name} mewed, dismissing ${apprentice.name} with a tail flick. ${apprentice.name} spent the day in camp.`;
            }
            CatConditions.recordContact([mentor, apprentice], "conversation", state.day);
            apprentice.notes.push(text);
            logEvent("training", text);
        }
        recordCatEvent(`mentor_${action}`, [mentor, apprentice], { description: text, importance: 3 });
        return text;
    }

    function socializePlayer(clanmateId, returnToProfile = false) {
        const cat = playerCat();
        if (!cat || !$("questCard").hidden) return;
        if (cat.quarantined) {
            showNotice("Rest in the medicine cat's den until your quarantine ends.");
            return;
        }
        const other = getCat(clanmateId);
        if (!other || other === cat || other.quarantined || talkedToClanmateToday(cat, other)) {
            showNotice("That clanmate is unavailable to talk right now.");
            return;
        }

        const returnView = selectedView;
        function finishConversation() {
            switchView(returnView);
            render();
            if (returnToProfile) $("profilePanel")?.focus();
        }

        function showReply(text) {
            saveGame(false);
            StoryEvents.showClanmateReply(other, text, finishConversation);
        }

        StoryEvents.showClanmateConversation(cat, other, choice => {
            if (choice.cancelled) {
                finishConversation();
                return;
            }

            const confession = choice.talkAboutFeelings && StoryEvents.playerConfession(cat, other);
            if (choice.talkAboutFeelings && !confession) {
                showReply("The moment passed before you could bring it up.");
                return;
            }

            if (state.playerConversations?.day !== state.day) {
                state.playerConversations = { day: state.day, pairs: [] };
            }
            state.playerConversations.pairs.push([cat.id, other.id]);
            if (choice.nurseryMentorReturn) {
                showReply(resolveNurseryMentorRequest(cat, other));
                return;
            }
            if (choice.mentorship) {
                showReply(resolveMentorConversation(cat, other, choice.mentorship));
                return;
            }
            CatConditions.recordContact([cat, other], "conversation", state.day);

            if (choice.followUp) {
                showReply(StoryEvents.resolveClanmateFollowUp(cat, other, choice.followUp));
                return;
            }
            if (confession) {
                StoryEvents.recordEvent(confession);
                saveGame(false);
                StoryEvents.showStoryEvent(confession, { confessor: cat, target: other }, (response, participants) => {
                    const outcome = applyStoryChoice(response, participants) || response.outcome;
                    logEvent("story", `${confession.title} - ${outcome}`);
                    showReply(outcome);
                });
                return;
            }

            const bond = relationship(cat, other);
            const gain = Relationships.routineBondGain(bond, choice.bond ?? 3);
            const text = choice.activity ? `${choice.outcome} ${spendTimeTogether(cat, other, choice.activity)}` : choice.outcome;
            if (choice.activity) {
                const otherBond = relationship(other, cat);
                Relationships.setRelationship(cat, other, bond + gain,
                    otherBond + Relationships.routineBondGain(otherBond, 3));
            } else {
                setRelationship(cat, other, bond + gain);
                cat.energy = Math.max(0, cat.energy - 4);
            }
            refreshMutualCrush(cat, other);
            const newCrushes = [tryDevelopCrush(cat, other), tryDevelopCrush(other, cat)].filter(Boolean);
            const summary = [text, `Their bond is now ${relationshipLabel(relationship(cat, other))}.`, ...newCrushes].join(" ");
            const privateReport = choice.spendTime && ClanIncidents.share(other, cat);
            if (choice.spendTime) ClanIncidents.share(cat, other);
            cat.notes.push(summary);
            logEvent("relationship", summary);
            showReply(privateReport ? `${summary}\n\n${privateReport}` : summary);
        });
    }

    function restPlayer() {
        const c = playerCat();
        if (!c) return;

        c.energy = clamp(c.energy + 30, 0, 100);
        c.health = clamp(c.health + rand(3, 8), 0, 100);
        c.hunger = clamp(c.hunger - 10, 0, 100);

        const text = `${c.name} rested in a warm patch of sunlight and recovered.`;

        c.notes.push(text);
        logEvent("cat", text);
        showNotice(text);
        render();
    }


    function holdApprenticeLesson(mentor, apprentice, skill) {
        // A more experienced mentor is better at teaching this skill.
        const mentorSkill = CatConditions.skill(mentor, skill);
        const apprenticeSkill = apprentice.skills[skill] || 0;
        CatConditions.recordContact([mentor, apprentice], "conversation", state.day);

        // Skilled mentors and apprentices with more room to improve
        // have a better chance of making progress.
        const learningChance = clamp(
            0.20 +
            mentorSkill * 0.055 +
            (10 - apprenticeSkill) * 0.025,
            0.15,
            0.90
        );

        let text;

        if (apprenticeSkill >= 10) {
            text =
                `${mentor.name} worked with ${apprentice.name} on ${skill}, ` +
                `but the apprentice has already mastered this skill.`;
        } else if (mentorSkill < apprenticeSkill) {
            text =
                `${mentor.name} worked with ${apprentice.name} on ${skill}, ` +
                `but it is clear that ${apprentice.name} has already surpassed ${CatPronouns.get(apprentice).possessive} teacher on this task.`
        } else if (chance(learningChance)) {
            // Usually gain one point. A highly skilled mentor can
            // occasionally help the apprentice gain two.
            const gain =
                mentorSkill >= 8 && chance(0.25) ? 2 : 1;

            const oldSkill = apprenticeSkill;
            const newSkill = clamp(oldSkill + gain, 0, Math.min(10, mentorSkill));
            const actualGain = newSkill - oldSkill;

            apprentice.skills[skill] = newSkill;
            apprentice.experience += actualGain;

            text =
                `${mentor.name} trained ${apprentice.name} in ${skill}. ` +
                `With guidance from a ${mentorSkill}/10 mentor, ` +
                `${apprentice.name} improved from ${oldSkill}/10 ` +
                `to ${newSkill}/10.`;
        } else {
            text =
                `${mentor.name} practiced ${skill} with ${apprentice.name}. ` +
                `The apprentice struggled with the lesson, but gained experience.`;

            apprentice.experience += 1;
        }

        // Training takes energy and makes the apprentice hungrier.
        apprentice.energy = clamp(apprentice.energy - 8, 0, 100);
        apprentice.hunger = clamp(apprentice.hunger + 5, 0, 100);
        mentor.energy = clamp(mentor.energy - 4, 0, 100);

        apprentice.notes.push(text);
        logEvent("training", text);
        recordExamPractice(apprentice, skill, mentor);
        ClanSocial.mentorLesson(mentor, apprentice);
        return text;
    }

    function apprenticeTrainingEvent(onDuty) {
        const apprentices = livingCats().filter(c =>
            c.rank === "Apprentice" &&
            c.age >= 6 &&
            !ClanDiscipline.hasChores(c, state.day) &&
            CatConditions.duty(c, state.day) !== "rest" &&
            c.energy >= 15 &&
            (!ApprenticeExams.practiceGoal(c, state.day) || !onDuty.has(c))
        );

        // No apprentices ready to train, or no event today.
        if (!apprentices.length || !chance(0.28)) return;

        // Choose one apprentice for today's training session.
        const trainingFocus = cat => {
            const goal = ApprenticeExams.practiceGoal(cat, state.day);
            return [MedicineExams.trainingFocus(cat), goal?.completedDay == null ? goal?.skill : null, ...SensoryAccess.retrainingSkills(cat),
                ApprenticeExams.trainingFocus(cat)]
                .find(skill => skill && canTrainNpcSkill(cat, skill));
        };
        const focused = apprentices.filter(cat => trainingFocus(cat));
        const mentorships = apprentices.filter(cat => {
            const mentor = getCat(cat.mentorId);
            return mentor?.mentorshipGoal?.apprenticeId === cat.id && !onDuty.has(cat) && !onDuty.has(mentor) &&
                CatConditions.duty(mentor, state.day) !== "rest" &&
                mentor.health >= 35 && mentor.energy >= 25 && state.campRestDay !== state.day;
        });
        const preferred = focused.length ? focused : mentorships;
        const apprentice = pick(preferred.length && chance(.75) ? preferred : apprentices);
        const focus = trainingFocus(apprentice);
        const cats = livingCats();
        const nursery = queenDutyCats(cats);
        const eligibleMentors = cats.filter(c =>
            c.id !== apprentice.id &&
            c.id !== apprentice.nurseryMentorship?.originalMentorId &&
            !nursery.has(c) &&
            c.age >= 12 &&
            CatConditions.duty(c, state.day) !== "rest" &&
            (c.mentorshipGoal?.apprenticeId !== apprentice.id ||
                (!onDuty.has(c) && !onDuty.has(apprentice) && c.health >= 35 && c.energy >= 25 &&
                    state.campRestDay !== state.day)) &&
            (apprentice.medicineTrack ? c.rank === "Medicine Cat" :
                ["Warrior", "Elder", "Deputy", "Leader"].includes(c.rank))
        );

        // Prefer the assigned mentor, if they are still eligible.
        const mentor = eligibleMentors.find(
            c => c.id === apprentice.mentorId
        ) || (eligibleMentors.length ? pick(eligibleMentors) : null);

        if (focus && (!mentor || CatConditions.skill(mentor, focus) <= (apprentice.skills[focus] ?? 0))) {
            apprentice.skills[focus] = (apprentice.skills[focus] ?? 0) + 1;
            apprentice.experience += 1;
            apprentice.energy = clamp(apprentice.energy - 8, 0, 100);
            apprentice.hunger = clamp(apprentice.hunger + 5, 0, 100);
            const exam = apprentice.medicineTrack ? "medicine cat" : "warrior";
            const text = `${apprentice.name} worked on ${focus} in preparation for the ${exam} exam.`;
            apprentice.notes.push(text);
            logEvent("training", text);
            recordExamPractice(apprentice, focus);
            return;
        }
        if (!mentor) return;

        const eligibleSkills = apprenticeLessonSkills(apprentice).filter(skill =>
            (apprentice.skills[skill] || 0) < 10 &&
            canTrainNpcSkill(apprentice, skill) &&
            CatConditions.skill(mentor, skill) > (apprentice.skills[skill] || 0)
        );

        if (!focus && !eligibleSkills.length) return;
        holdApprenticeLesson(mentor, apprentice, focus ?? pick(eligibleSkills));
        if (apprentice.mentorId !== mentor.id || !chance(.35)) return;
        const event = { id: "mentor_rivalry", pairCooldown: 12 };
        const students = apprentices.filter(cat => cat !== apprentice && cat.mentorId === mentor.id &&
            StoryEvents.canPairExperienceEvent(event, cat, apprentice));
        if (!students.length) return;
        const overlooked = pick(students);
        if (Relationships.startRivalry(overlooked, apprentice, "mentor_praise", mentor.id, state.day)) {
            StoryEvents.recordPairEvent(event.id, overlooked, apprentice);
            rememberEvent(overlooked, "became_rivals", {
                description: `${overlooked.name} heard ${mentor.name} praise ${apprentice.name}'s training and decided to outdo ${CatPronouns.get(apprentice).object} next time.`,
                importance: 3, participants: [apprentice.id, mentor.id]
            });
            logEvent("training", `${mentor.name} praised ${apprentice.name}'s effort. ${overlooked.name} vowed to do better next time.`);
        }
    }



    function promoteKit(cat, promotions, mentorChoice) {
        if (cat.rank !== "Kit" || cat.age < ClanDiscipline.progressAge(cat)) return false;
        const kitName = cat.name;
        cat.rank = "Apprentice";
        updateCatName(cat);
        GrowingUp.kitPromoted(cat, state.day);
        const cats = livingCats();
        const healer = cats.find(member => member.rank === "Medicine Cat" &&
            member.reservedMedicineKitId === cat.id);
        if (healer) {
            delete healer.reservedMedicineKitId;
        }
        const leader = cats.find(member => member.rank === "Leader") ?? cats.find(member => member.rank === "Deputy");
        let mentor;
        if (healer && !queenDutyCats(cats).has(healer) && hasMedicineApprenticeSlot()) {
            mentor = healer;
            assignMedicineApprentice(healer, cat, false);
        } else {
            mentor = mentorChoice === undefined ? chooseApprenticeMentor(leader, cats) :
                apprenticeMentors(cats).find(candidate => candidate.id === mentorChoice);
            if (mentor) cat.mentorId = mentor.id;
        }
        promotions.push({ apprentice: cat, kitName, mentor });
        return true;
    }

    function apprenticeCeremonyEntry(apprentice, kitName, speaker, mentor, cats) {
        const role = apprentice.medicineTrack ? "medicine cat apprentice" : "warrior apprentice";
        const mentorAnnouncement = mentor ? ` Your mentor will be ${mentor.name}.` : "";
        const naming = speaker
            ? `“${kitName}, you are ${apprentice.age} moons old today. Step forward and take the name ${apprentice.name}. You will train as a ${role}.${mentorAnnouncement}”`
            : `${kitName} took the name ${apprentice.name} and began training as a ${role}.`;
        const former = clanHistoryCats().find(cat => cat.id === (mentor?.formerMentorId ?? mentor?.mentorId));
        const lesson = mentor && (apprentice.medicineTrack ? "healing" :
            ["hunting", "fighting", "climbing", "swimming"].reduce((best, skill) =>
                CatConditions.skill(mentor, skill) > CatConditions.skill(mentor, best) ? skill : best));
        const example = former ? `Carry on what ${former.name} taught you.` : "Share the lessons you have learned with the Clan.";
        const article = /^[aeiou]/i.test(mentor?.personality ?? "") ? "an" : "a";
        const charge = !mentor ? "The Clan will choose a mentor when one is available." :
            mentor === speaker ? `“I'll guide your training myself, ${apprentice.name}, and teach you what I know about ${lesson}.”` :
                `"${mentor.name}, step forward. You've shown us what ${article} ${mentor.personality} cat is capable of and your depth of knowledge about ${lesson}. Guide ${apprentice.name} in training. ${example}"`;
        const near = mentor && mentor !== speaker ? `${mentor.name} stepped forward.` : "";
        const salute = mentor && !mentor.quarantined && !apprentice.quarantined
            ? `${mentor.name} touched noses with ${apprentice.name}. ` : "";
        const family = cats.filter(cat => cat !== apprentice && cat !== mentor && !cat.quarantined &&
            (apprentice.parents?.includes(cat.id) || cat.parents?.some(id => apprentice.parents?.includes(id))));
        return {
            apprenticeId: apprentice.id, mentorId: mentor?.id, familyIds: family.map(cat => cat.id),
            naming, charge: [near, charge].filter(Boolean).join(" "), salute: salute.trim()
        };
    }

    function recordApprenticeCeremony(promotions, presidingCat) {
        const living = promotions.filter(({ apprentice }) => apprentice.alive);
        if (!living.length) return;
        const cats = livingCats();
        const speaker = presidingCat === undefined ? cats.find(cat => cat.rank === "Leader" && canLeadMeeting(cat)) ??
            cats.find(cat => cat.rank === "Deputy" && !cat.quarantined && cat.health > 20) ??
            living.find(({ mentor }) => mentor?.alive && !mentor.quarantined)?.mentor : presidingCat;
        const names = new Intl.ListFormat("en").format(living.map(({ kitName }) => kitName));
        const meeting = speaker ? `${speaker.name} called the Clan together to name ${names}.` :
            `The Clan gathered to name ${names}.`;
        const apprentices = living.map(({ apprentice, kitName, mentor }) =>
            apprenticeCeremonyEntry(apprentice, kitName, speaker, mentor?.alive ? mentor : null, cats));
        const mentors = new Set(living.map(({ mentor }) => mentor).filter(mentor => mentor?.alive));
        for (const mentor of mentors) mentor.respect = Math.min(100, (mentor.respect ?? 50) + 2);
        const cheers = living.map(({ apprentice }) => `${apprentice.name}! ${apprentice.name}!`).join(" ");
        const welcome = `The Clan called out, "${cheers}"`;
        const description = [meeting, ...apprentices.flatMap(entry => [entry.naming, entry.charge, entry.salute]), welcome]
            .filter(Boolean).join(" ");
        const participants = [...new Set([speaker, ...apprentices.flatMap(entry =>
            [entry.apprenticeId, entry.mentorId, ...entry.familyIds].map(getCat))])];
        recordCatEvent("apprentice_ceremony", participants, { description, importance: 4 });
        logEvent("rank", description);

        const involved = participants.some(cat => cat?.id === state.playerCatId);
        if (involved) {
            (state.pendingApprenticeCeremonies ??= []).push({
                playerId: state.playerCatId, speakerId: speaker?.id, meeting, apprentices, welcome
            });
        } else {
            for (const entry of apprentices) greetAfterApprenticeCeremony(entry);
        }
    }

    function greetAfterApprenticeCeremony(entry, action) {
        const apprentice = getCat(entry.apprenticeId);
        if (!apprentice) return;
        const mentor = getCat(entry.mentorId);
        const family = entry.familyIds.map(getCat).filter(cat => cat && !cat.quarantined);
        const recipients = action === "finish" ? [] : action === "mentor" || !family.length ? [mentor] : family;
        completeApprenticeGreeting(apprentice, recipients);
    }

    function completeApprenticeGreeting(apprentice, recipients) {
        const cats = recipients.filter(cat => cat && !cat.quarantined && !apprentice.quarantined);
        if (!cats.length) return;
        for (const cat of cats) {
            Relationships.setRelationship(apprentice, cat, relationship(apprentice, cat) + 1,
                relationship(cat, apprentice) + 1);
        }
        const names = new Intl.ListFormat("en").format(cats.map(cat => cat.name));
        recordCatEvent("apprentice_welcome", [apprentice, ...cats], {
            description: `${apprentice.name} went to see ${names} after the Clan meeting.`, importance: 3
        });
    }

    function showApprenticeCeremony() {
        if (!$("questCard").hidden) return false;
        const pending = state.pendingApprenticeCeremonies ?? [];
        const ceremony = pending.find(entry => entry.playerId === state.playerCatId &&
            (entry.apprentices ?? [entry]).some(apprentice => getCat(apprentice.apprenticeId)));
        if (!ceremony) return false;
        const apprentices = (ceremony.apprentices ?? [ceremony]).filter(entry => getCat(entry.apprenticeId));
        const speaker = getCat(ceremony.speakerId);
        const player = playerCat();
        const playerEntry = apprentices.find(entry => entry.apprenticeId === player.id);
        const choices = [{ id: "finish", text: "Let the Clan meeting end" }];
        if (playerEntry && !player.quarantined) {
            const mentor = getCat(playerEntry.mentorId);
            if (playerEntry.familyIds.map(getCat).some(cat => cat && !cat.quarantined)) {
                choices.unshift({ id: "family", text: "Go greet your family" });
            }
            if (mentor && !mentor.quarantined) choices.unshift({ id: "mentor", text: `Go see ${mentor.name}` });
        }
        const dialogue = {
            start: { text: ceremony.meeting, decisionMaker: "viewer", choices: [{ text: "Listen", next: "name0" }] },
            welcome: { text: ceremony.welcome, decisionMaker: "viewer", choices }
        };
        apprentices.forEach((entry, index) => {
            const next = index + 1 < apprentices.length ? `name${index + 1}` : "welcome";
            dialogue[`name${index}`] = { speaker: "speaker", text: entry.naming, decisionMaker: "viewer",
                choices: [{ text: entry.mentorId ? "Hear the mentor's charge" : "Continue the ceremony", next: `mentor${index}` }] };
            dialogue[`mentor${index}`] = { speaker: "speaker", text: [entry.charge, entry.salute].filter(Boolean).join(" "),
                decisionMaker: "viewer", choices: [{ text: next === "welcome" ? "Hear the Clan call the new names" :
                    "Watch the next apprentice step forward", next }] };
        });
        StoryEvents.showStoryEvent({
            title: "Apprentice Ceremony", dialogue
        }, { viewer: player, speaker }, choice => {
            state.pendingApprenticeCeremonies = pending.filter(entry => entry !== ceremony);
            for (const entry of apprentices) greetAfterApprenticeCeremony(entry, entry === playerEntry ? choice.id : undefined);
            saveGame(false);
            render();
        });
        return true;
    }

    function advanceMoon(promotions, awaitLeaderCeremony) {
        livingCats().forEach(c => {
            // Dead cats don't age.
            if (!c.alive) return;

            // Age the cat by one moon.
            c.age += 1;

            if (!(awaitLeaderCeremony && c.rank === "Kit" && c.age >= 6) && !promoteKit(c, promotions)) updateCatName(c);
        });

        // Check after every cat has aged so results do not depend on roster order.
        updateCrushEligibility();

        logEvent(
            "moon",
            `A new moon has passed. The clan is now in moon ${state.moon}.`
        );
    }

    function updateCatName(cat) {
        // Keep established names for adult ranks.
        if (
            cat.rank === "Prisoner" ||
            cat.rank === "Warrior" ||
            cat.rank === "Queen" ||
            cat.rank === "Deputy" ||
            cat.rank === "Leader" ||
            cat.rank === "Medicine Cat" ||
            cat.rank === "Elder"
        ) {
            return;
        }

        // Remove only an age-based suffix.
        const prefix = cat.name.replace(/(kit|paw)$/i, "");

        cat.name = `${prefix}${cat.rank === "Kit" ? "kit" : "paw"}`;
    }

    function learnAboutOutsideTie(mate, partner, lead) {
        if (!mate.relationships.mates.includes(partner.id) ||
            !partner.relationships.mates.includes(mate.id) ||
            partner.relationships.mates.includes(lead.id)) return false;

        const concern = mateConcern(mate, partner);
        const key = `${lead.type}:${lead.id}`;
        if (concern.heard[key] === lead.day) return false;
        if (concern.pending && (concern.pending.type === "relationship" || lead.type === "crush")) return false;

        concern.heard[key] = lead.day;
        concern.suspicion = clamp(concern.suspicion + (lead.type === "relationship" ? 3 : 2), 0, 5);
        concern.pending = { type: lead.type, targetId: lead.id };
        return true;
    }

    function tryGenerateGossip(cat, other) {
        if (ClanIncidents.share(cat, other) || ClanIncidents.share(other, cat)) return "";
        const thirdCats = livingCats().filter(candidate =>
            candidate.id !== cat.id &&
            candidate.id !== other.id
        );

        if (thirdCats.length === 0) return "";

        let gossipChance = 0.65;

        if (cat.personality === "curious") gossipChance += 0.20;
        if (cat.personality === "observant") gossipChance += 0.15;
        if (cat.personality === "playful") gossipChance += 0.10;
        if (cat.personality === "loyal") gossipChance -= 0.08;

        if (!chance(clamp(gossipChance, 0.05, 0.95))) {
            return "";
        }

        const subject = pick(thirdCats);

        const listeningMates = [cat, other].filter(listener =>
            subject.relationships.mates.includes(listener.id) &&
            listener.relationships.mates.includes(subject.id)
        );
        for (const mate of listeningMates) {
            const concern = mateConcern(mate, subject);
            const secretPartners = subject.relationships.secretPartners || {};
            const leads = [
                ...Object.entries(secretPartners).map(([id, day]) => ({ id, day, type: "relationship" })),
                ...subject.relationships.crushes.filter(id => !(id in secretPartners)).map(id => ({
                    id, day: subject.relationships.crushStartDays?.[id] ?? 0, type: "crush"
                }))
            ].filter(lead => {
                return getCat(lead.id) && !subject.relationships.mates.includes(lead.id) &&
                    concern.heard[`${lead.type}:${lead.id}`] !== lead.day;
            });

            const lead = leads[0];
            if (lead && chance(0.60) && learnAboutOutsideTie(mate, subject, lead)) {
                const target = getCat(lead.id);
                const news = lead.type === "relationship"
                    ? `has been seeing ${target.name} in secret`
                    : `may have feelings for ${target.name}`;
                return `${mate.name} hears that ${subject.name} ${news}.`;
            }
        }

        const hasCrushes = Array.isArray(subject.relationships?.crushes) && subject.relationships.crushes.some(id =>
            livingCats().some(candidate => candidate.id === id));


        if (hasCrushes && chance(0.50)) {
            const crushIds = subject.relationships.crushes.filter(id =>
                livingCats().some(candidate => candidate.id === id)
            );

            const crush = getCat(pick(crushIds));

            if (crush) {
                const listeners = [cat, other];

                // Only cats who don't already know this rumor can discover it.
                const discoveringCats = listeners.filter(listener => {
                    // Checks if cat already knows about that particular crush 
                    const alreadyKnows = window.Gossip.knowsGossip(listener, {
                        type: "crush",
                        subjectId: subject.id,
                        targetId: crush.id
                    });

                    return (
                        listener.id !== subject.id &&
                        !alreadyKnows
                    );
                });

                if (discoveringCats.length > 0) {
                    discoveringCats.forEach(listener => {
                        const gossip = window.Gossip.createGossip(
                            "crush",
                            subject.id,
                            crush.id,
                            { heardDay: state.day, heardWithId: listener === cat ? other.id : cat.id }
                        );

                        if (!window.Gossip.recordGossip(listener, gossip)) return;

                        // Only the cat who heard the gossip knows about the competition.
                        if (listener.relationships.crushes.includes(crush.id) &&
                            subject.relationships.crushes.includes(crush.id) &&
                            Relationships.startRivalry(listener, subject, "shared_crush", crush.id, state.day)) {
                            rememberEvent(listener, "became_rivals", {
                                description: `${listener.name} learned that ${subject.name} had feelings for the same cat.`,
                                importance: 3, participants: [subject.id], privateOwnerId: listener.id
                            });
                        }
                        window.SocialReactions.reactToGossip(listener, gossip);
                        const secretDay = subject.relationships.secretPartners?.[crush.id];
                        learnAboutOutsideTie(listener, subject, {
                            id: crush.id,
                            day: secretDay ?? subject.relationships.crushStartDays?.[crush.id] ?? 0,
                            type: secretDay === undefined ? "crush" : "relationship"
                        });
                    });

                    return `${cat.name} and ${other.name} discussed ${subject.name}'s feelings for ${crush.name}.`;
                }

                return `${cat.name} and ${other.name} discussed a rumor about ${subject.name}.`;
            }
        }

        const rumors = [
            `${cat.name} told ${other.name} a little gossip about ${subject.name}.`,
            `${cat.name} and ${other.name} exchanged rumors about ${subject.name}.`,
            `${cat.name} shared an observation about ${subject.name} with ${other.name}.`
        ];

        return pick(rumors);
    }

    function startGiftStory(giver, friend, rival) {
        state.giftStory = {
            giverId: giver.id, friendId: friend.id, rivalId: rival.id,
            stage: "rumor", nextDay: state.day + 3
        };
        const description = `${friend.name} found a blue feather tucked into ${CatPronouns.get(friend).possessive} nest. There was no sign of who left it.`;
        rememberEvent(friend, "anonymous_gift", { description, importance: 3 });
        logEvent("story", description);
    }

    function finishGiftStory() {
        state.giftStory = null;
        state.nextGiftStoryDay = state.day + 15;
    }

    function advanceGiftStory() {
        const story = state.giftStory;
        if (!story || story.nextDay > state.day) return false;

        const giver = getCat(story.giverId);
        const friend = getCat(story.friendId);
        const rival = getCat(story.rivalId);
        if (!giver || !friend || !rival) {
            finishGiftStory();
            return false;
        }
        const rumorId = story.rumorId ??= `blue-feather:${story.nextDay}:${giver.id}:${friend.id}`;

        if (story.stage === "rumor") {
            const description = `${friend.name} heard that ${rival.name} had been mocking ${CatPronouns.get(friend).object} after patrol. ${friend.name} started keeping ${CatPronouns.get(friend).possessive} distance.`;
            Relationships.recordGrievance(friend, rival, "hurtful_rumor", rumorId, state.day);
            setRelationship(friend, rival, relationship(friend, rival) - 12);
            recordCatEvent("hurtful_rumor", [friend, rival], {
                description, importance: 3, logToChronicle: true
            });
            story.stage = "reveal";
            story.nextDay = state.day + 3;
            return true;
        }

        const viewpoint = getCat(state.playerCatId);
        const witness = viewpoint && viewpoint !== giver ? viewpoint : rival;
        const motive = ClanQuirks.motives[giver.hiddenMotive] ?? ClanQuirks.motives.possessive_friend;
        const explanation = StoryEvents.formatText(motive.line, { owner: giver, subject: friend });
        const disclosure = `${witness.name} heard ${giver.name} admit to leaving the blue feather and making up the story about ${rival.name}. ${giver.name} explained why. ${explanation}`;
        const choices = [
            { id: "confront", text: "Confront the gift-giver in front of the clan" },
            { id: "warn", text: `Tell ${friend.name} in private` },
            { id: "keep", text: "Keep the discovery to yourself" }
        ];
        if (witness === friend) choices[1].text = `Reassure ${rival.name} in private`;

        function resolve(choice) {
            if (state.giftStory !== story) return;
            ClanQuirks.rememberDiscovery(witness, giver, true);
            rememberEvent(witness, "uncovered_gift_giver", {
                description: disclosure, importance: 4, participants: [giver.id],
                privateOwnerId: witness.id
            });

            const exposed = choice.id === "confront";
            let outcome = `${witness.name} kept what ${CatPronouns.get(witness).subject} heard to ${CatPronouns.get(witness).reflexive}.`;
            if (choice.id !== "keep" || witness === friend) {
                ClanQuirks.rememberDiscovery(friend, giver);
                const description = `${friend.name} learned that ${giver.name} spread a false rumor to come between ${CatPronouns.get(friend).object} and ${rival.name}.`;
                Relationships.resolveGrievance(friend, rival, rumorId);
                Relationships.recordGrievance(friend, giver, "false_rumor", rumorId, state.day, {
                    strength: 2, privateOwnerId: exposed ? null : friend.id
                });
                rememberEvent(friend, "betrayed_by_friend", {
                    description, importance: 5, participants: [giver.id, rival.id],
                    rumorStarterId: giver.id,
                    privateOwnerId: exposed ? null : friend.id
                });
                if (!exposed || friend !== witness) {
                    setRelationship(friend, giver, relationship(friend, giver) - (exposed ? 24 : 16));
                }
                setRelationship(friend, rival, relationship(friend, rival) + 12);
                if (exposed) {
                    giver.quirkPublic = true;
                    giver.respect = clamp((giver.respect ?? 50) - 10, 0, 100);
                }
                if (choice.id !== "keep") {
                    outcome = exposed ? `${witness.name} called out ${giver.name} for lying in front of the clan. ${giver.name} lost standing.` :
                        witness === friend ? `${friend.name} reassured ${rival.name} in private.` :
                            `${witness.name} told ${friend.name} the truth in private.`;
                }
            }
            if (exposed) {
                setRelationship(witness, giver, relationship(witness, giver) - 45);
                setRelationship(giver, witness, relationship(giver, witness) - 45);
                recordCatEvent("public_callout", [witness, giver], {
                    description: outcome,
                    importance: 5
                });
            } else if (choice.id === "warn") {
                const recipient = witness === friend ? rival : friend;
                witness.trust = clamp((witness.trust ?? 50) + 5, 0, 100);
                setRelationship(recipient, witness, relationship(recipient, witness) + 5);
            }
            if (exposed) logEvent("story", outcome);
            finishGiftStory();
            saveGame(false);
            render();
            showNotice(outcome);
        }

        if (witness === viewpoint) {
            StoryEvents.showStoryEvent({
                title: "The blue feather",
                description: disclosure,
                decisionMaker: "witness",
                choices
            }, { witness }, resolve);
        } else {
            resolve(choices[1]);
        }
        return true;
    }

    function campWeatherDefault(spell) {
        if (spell.id === "thunderstorm") return "evacuate_storm";
        if (spell.id === "rain") return "move_supplies";
        if (spell.id === "frost") return state.prey < expectedMeals() ? "hunt" :
            ClanHerbs.total(state.herbInventory) < 4 ? "gather" : "shelter";
    }

    function weatherDisasterAlreadyPlanned(spell) {
        return spell && ["rain", "thunderstorm"].includes(spell.id) &&
            state.disaster?.weatherStart === spell.startsDay;
    }

    function findWeatherStory(cats) {
        const spell = state.weather?.spell;
        if (!spell || spell.sceneResolved || spell.endsDay < state.day ||
            weatherDisasterAlreadyPlanned(spell)) return null;
        const campDefault = campWeatherDefault(spell);
        const commander = campDefault ? weatherCommander() : null;
        if (campDefault && !commander) return null;
        const player = cats.find(cat => cat.id === state.playerCatId && canAdviseOnWeather(cat));
        const actor = player ?? commander ??
            cats.find(cat => cat.rank === "Leader") ?? cats.find(cat => cat.age >= 6);
        if (!actor) return null;

        let title, description, options, npcChoice, recipient;
        if (spell.id === "thunderstorm") {
            title = "Thunder Over Camp";
            const approaching = spell.startsDay > state.day;
            const opening = approaching
                ? "Angry, dark clouds cover the sky above camp, threatening a downpour. Nearby, thunder can be heard."
                : "A peal of thunder cracks above the camp, reverberating through the dens and causing a clanmate to yelp in surprise. After a heartbeat, drops of rain begin to steadily come down.";
            description = `${opening} The Clan has time to move to higher ground or secure its supplies.`;
            options = [
                ["evacuate_storm", "Get the Clan to higher ground"],
                ["move_supplies", "Carry the prey and bedding above the flood line"]
            ];
        } else if (spell.id === "rain") {
            title = "The Rising Bend";
            description = spell.startsDay > state.day
                ? "Rain clouds gather over Glassriver Bend. There is still time to carry the Clan's supplies above the flood line."
                : "Glassriver Bend is rising above its banks. The Clan can still carry its supplies above the flood line.";
            options = [["move_supplies", "Move the prey and bedding to higher ground"], ["wait", "Leave the supplies where they are"]];
        } else if (spell.id === "frost") {
            title = spell.startsDay > state.day ? "Before the First Frost" : "The First Frost";
            description = "The air has turned crisp and cold. The Clan still has time to prepare, but must choose a task to prioritize.";
            options = [["gather", "Gather extra herbs"], ["hunt", "Bring in extra prey"], ["shelter", "Reinforce the nursery and dens"]];
        } else if (spell.startsDay > state.day) {
            return null;
        } else if (spell.id === "heat") {
            recipient = pick(cats.filter(cat => cat !== actor));
            if (!recipient) return null;
            title = "A Place in the Shade";
            const enemies = Relationships.enmityWith(recipient, actor);
            const rivals = Relationships.rivalriesWith(recipient, actor).length;
            const reaction = enemies ? "gives {actor:object} a wary look." :
                rivals ? "asks which of them spotted it first." : "makes room beside {recipient:reflexive}.";
            description = `{actor} reaches a patch of shade just as {recipient} arrives. {recipient} ${reaction}`;
            options = [["share_shade", "Share the shade"], ["give_shade", `Give ${recipient.name} the spot`]];
            npcChoice = enemies ? "give_shade" : "share_shade";
        } else if (spell.id === "snow" && state.prey > 0 && state.prey < expectedMeals()) {
            recipient = cats.filter(cat => cat !== actor)
                .sort((a, b) => b.hunger - a.hunger || a.health - b.health)[0];
            if (!recipient) return null;
            title = "The Last Mouse";
            description = `Snow has covered the hunting trails. ${actor.name} finds a mouse in the nearly empty prey pile as ${recipient.name} comes looking for food.`;
            options = [["give_mouse", `Give the mouse to ${recipient.name}`], ["split_mouse", "Split the mouse"]];
            npcChoice = recipient.hunger >= actor.hunger ? "give_mouse" : "split_mouse";
        } else {
            return null;
        }

        if (commander) {
            npcChoice = campDefault;
            options = weatherResponseChoices(options, commander, player);
            if (player && player !== commander) description += " {commander} asks what you think the Clan should do.";
            if (commandsWeatherResponse(commander, player)) {
                const choices = options.map(([id, text]) => ({ id, text }));
                spell.commandAdvice = getLeaderAdvice(commander, choices, spell.commandAdvice);
                description += leaderAdviceText(spell.commandAdvice, choices);
            }
        }
        return {
            participants: commander && commander !== actor ? { actor, commander } : recipient ? { actor, recipient } : { actor },
            event: {
                id: `weather_${spell.id}`, title, description, decisionMaker: "actor", npcChoice,
                choices: options.map(([id, text]) => ({
                    id, text, effects: [{ type: "weather_choice", action: id, spellStart: spell.startsDay }]
                }))
            }
        };
    }

    function resolveWeatherChoice({ action, spellStart }, { actor, recipient }) {
        const spell = state.weather?.spell;
        if (!spell || spell.startsDay !== spellStart || spell.sceneResolved || weatherDisasterAlreadyPlanned(spell)) return;
        const campDefault = campWeatherDefault(spell);
        const commander = campDefault ? weatherCommander() : null;
        if (campDefault && !commander) return;
        const adviser = actor === playerCat() && canAdviseOnWeather(actor) ? actor : null;
        let reaction;
        if (commander) ({ action, reaction } = decideWeatherResponse(commander, adviser, action, campDefault));
        spell.sceneResolved = true;
        let outcome;
        switch (action) {
            case "evacuate_storm": {
                outcome = `${commander.name} led the Clan to high ground to wait out the thunderstorm.`;
                break;
            }
            case "move_supplies":
                state.floodSuppliesSafeUntil = spell.endsDay + 2;
                commander.energy = Math.max(0, commander.energy - 5);
                outcome = `${commander.name} ordered the Clan to move the prey and bedding above the flood line.`;
                break;
            case "gather": {
                const stock = state.herbInventory;
                const herb = [...ClanHerbs.medicinal].sort((a, b) => ClanHerbs.count(stock, a) - ClanHerbs.count(stock, b))[0];
                stock[herb.id] = ClanHerbs.count(stock, herb) + 2;
                outcome = `${commander.name} sent cats to gather herbs. They added 2 × ${herb.name} to the den before the frost.`;
                break;
            }
            case "hunt":
                state.prey += 3;
                outcome = `${commander.name} sent cats hunting. They brought in three prey before the frost.`;
                break;
            case "shelter":
                state.nurseryShelterUntil = state.weather.seasonStart + ClanWeather.DAYS_PER_SEASON * 2 - 1;
                outcome = `${commander.name} ordered the Clan to reinforce the dens. Cats will have more warm, sheltered space during Leaf-bare snow.`;
                break;
            case "share_shade":
            case "give_shade": {
                const shared = action === "share_shade";
                recipient.energy = Math.min(100, recipient.energy + (shared ? 6 : 10));
                if (shared) actor.energy = Math.min(100, actor.energy + 6);
                setRelationship(actor, recipient, relationship(actor, recipient) + 3);
                outcome = shared
                    ? `${actor.name} and ${recipient.name} cooled down in the shade together.`
                    : `${actor.name} let ${recipient.name} rest in the shade.`;
                break;
            }
            case "give_mouse":
            case "split_mouse": {
                if (state.prey < 1) return "The prey pile was already empty.";
                const shared = action === "split_mouse";
                state.prey--;
                recipient.hunger = Math.max(0, recipient.hunger - (shared ? 22 : 45));
                if (shared) actor.hunger = Math.max(0, actor.hunger - 22);
                setRelationship(actor, recipient, relationship(actor, recipient) + 4);
                outcome = shared
                    ? `${actor.name} split the mouse with ${recipient.name}.`
                    : `${actor.name} gave ${recipient.name} the mouse.`;
                break;
            }
            default:
                outcome = `${commander.name} decided to leave the supplies in camp.`;
        }
        if (commander && commandsWeatherResponse(commander, adviser)) {
            const response = respondToLeaderAdvice(commander, spell.commandAdvice, action);
            if (response) outcome += ` ${response}`;
        }
        if (reaction) outcome = `${reaction} ${outcome}`;
        recordCatEvent(`weather_${spell.id}`, [...new Set([commander ?? actor, adviser, recipient].filter(Boolean))], {
            description: outcome, importance: 3
        });
        return outcome;
    }

    const DEATHBERRY_DISCOVERY_COOLDOWN = 30;

    function showDeathberryDiscovery() {
        const pending = state.pendingDeathberryDiscovery;
        if (!pending) return false;
        const healer = getCat(pending.healerId);
        if (!healer || healer.rank !== "Medicine Cat" || healer.id !== state.playerCatId) {
            delete state.pendingDeathberryDiscovery;
            return false;
        }
        if (!$("questCard").hidden) return true;

        StoryEvents.showStoryEvent({
            id: "deathberry_discovery",
            title: "Red Berries Near Camp",
            description: `${healer.name} spots a bush flush with red berries near camp and recognizes it at once. This is a deathberry bush, named for the deadliness of its berries. It cannot be used to heal, but it might come in handy one day. Should ${healer.name} collect some for the den or leave them alone?`,
            decisionMaker: "healer",
            choices: [
                { id: "leave", text: "Leave the deathberries alone" },
                { id: "collect", text: "Collect a deathberry" }
            ]
        }, { healer }, choice => {
            if (state.pendingDeathberryDiscovery !== pending) return;
            delete state.pendingDeathberryDiscovery;
            const collected = choice.id === "collect";
            if (collected) healer.deathberryCache = (healer.deathberryCache ?? 0) + 1;
            const outcome = collected ? `${healer.name} tucked a deathberry into a hidden cache within ${CatPronouns.get(healer).possessive} den.`
                : `${healer.name} decided to leave the deathberries alone.`;
            rememberEvent(healer, "deathberry_discovery", {
                description: outcome, importance: 3, privateOwnerId: healer.id
            });
            saveGame(false);
            render();
            showNotice(outcome);
        });
        return true;
    }

    function tryDeathberryDiscovery() {
        const healer = getCat(state.playerCatId);
        if (healer?.rank !== "Medicine Cat" || !canPatrol(healer) ||
            state.day - (state.lastDeathberryDiscoveryDay ?? -DEATHBERRY_DISCOVERY_COOLDOWN) < DEATHBERRY_DISCOVERY_COOLDOWN ||
            !chance(.04)) return false;
        state.lastDeathberryDiscoveryDay = state.day;
        state.pendingDeathberryDiscovery = { healerId: healer.id };
        StoryEvents.recordEvent({ id: "deathberry_discovery" });
        return true;
    }

    function prepareDailyStory() {
        const storyCats = livingCats().filter(cat => !cat.quarantined && cat.rank !== "Prisoner");
        const ordinaryStorySlot = StoryEvents.canTriggerEvent();
        const weatherStory = ordinaryStorySlot && findWeatherStory(storyCats);
        if (!ordinaryStorySlot && !weatherStory) return;
        if (!weatherStory && tryDeathberryDiscovery()) return;

        const admirerEvent = ordinaryStorySlot && StoryEvents.events.find(event => event.id === "known_admirer");
        const admirerParticipants = admirerEvent
            ? StoryEvents.selectParticipants(admirerEvent, storyCats, state.playerCatId)
            : null;
        const priorityStory = weatherStory ||
            StoryEvents.findMateConflict(storyCats) ||
            StoryEvents.findRescueThanks(storyCats) ||
            StoryEvents.findFriendshipReassessment(storyCats, state.playerCatId) ||
            (ordinaryStorySlot && GrowingUp.findStory(storyCats)) ||
            StoryEvents.findClanReconciliation(storyCats, state.playerCatId) ||
            (chance(.15) && StoryEvents.findMutualConfession(storyCats, state.playerCatId)) ||
            (admirerParticipants && { event: admirerEvent, participants: admirerParticipants }) ||
            ClanQuirks.findStory(storyCats) ||
            (chance(.30) && StoryEvents.findApprenticeStory(storyCats, state.playerCatId)) ||
            (chance(.20) && StoryEvents.findClanFight(storyCats, state.playerCatId)) ||
            (chance(.35) && StoryEvents.findClanArgument(storyCats, state.playerCatId)) ||
            (chance(.24) && StoryEvents.findDisciplineStory(storyCats, state.playerCatId));
        if (!priorityStory && !StoryEvents.shouldTriggerEvent()) return;

        const availableEvents = StoryEvents.events.filter(event =>
            event.id !== "known_admirer" && !StoryEvents.isEventOnCooldown(event));
        let event = priorityStory?.event || StoryEvents.getRandomEvent(availableEvents);
        if (!event) return;

        const rescue = event.id === "broken_ground";
        const candidates = rescue ? storyCats.filter(canPatrol) : storyCats;
        const participants = priorityStory?.participants ||
            StoryEvents.selectParticipants(event, candidates, state.playerCatId);
        if (!participants) return;

        if (rescue) event = StoryEvents.buildBrokenGround(event, participants, candidates);
        if (event.id === "abandoned_kit" && participants.patrol.id === state.playerCatId &&
            ClanAdoptions.canParent(participants.patrol)) {
            event = StoryEvents.offerRescuerAdoption(event);
        }

        CatConditions.recordContact(Object.values(participants).filter(Boolean), "conversation", state.day);
        StoryEvents.recordEvent(event);
        if (!event.private) {
            logEvent("story", `${event.title}: ${StoryEvents.formatText(event.description, participants)}`);
        }

        if (StoryEvents.involvesPlayer(participants, state.playerCatId)) {
            state.pendingDailyStory = {
                event,
                participantIds: Object.fromEntries(Object.entries(participants).map(([role, cat]) => [role, cat?.id]))
            };
        } else if (event.dialogue) {
            StoryEvents.runNpcDialogue(event, participants, choice => {
                const outcome = applyStoryChoice(choice, participants) || choice.outcome || choice.text ||
                    "The event came to an end.";
                logEvent("story", `${event.title} — ${outcome}`);
            });
        } else {
            const selectedChoice = event.choices.find(choice => choice.id === event.npcChoice) ?? pick(event.choices);
            const { choice, participants: choiceParticipants } =
                StoryEvents.resolveChoiceParticipants(event, selectedChoice, participants);
            StoryEvents.recordEventParticipants(event, choiceParticipants);
            const outcome = StoryEvents.formatText(
                applyStoryChoice(choice, choiceParticipants) || choice.outcome || choice.text, choiceParticipants
            );
            const cue = event.private ? "" : StoryEvents.eventCue(choiceParticipants);
            logEvent("story", `${event.title} - ${[cue, outcome].filter(Boolean).join(" ")}`);
        }
    }

    function showDailyStory() {
        const pending = state.pendingDailyStory;
        if (!pending) return false;

        const { participantIds } = pending;
        let { event } = pending;
        let participants = Object.fromEntries(Object.entries(participantIds).map(([role, id]) => [role, getCat(id)]));
        const spell = state.weather?.spell;
        const campWeather = ["weather_thunderstorm", "weather_rain", "weather_frost"].includes(event.id);
        let superseded = event.id === "wildfire_warning";
        if (campWeather) {
            const savedStart = event.choices?.[0]?.effects?.find(effect => effect.type === "weather_choice")?.spellStart;
            const rebuilt = spell && event.id === `weather_${spell.id}` && (savedStart == null || savedStart === spell.startsDay) &&
                findWeatherStory(livingCats().filter(cat => !cat.quarantined && cat.rank !== "Prisoner"));
            if (rebuilt) ({ event, participants } = rebuilt);
            else superseded = true;
        }
        if (superseded || (!campWeather && Object.entries(participantIds).some(([role, id]) => id && !participants[role])) ||
            !StoryEvents.involvesPlayer(participants, state.playerCatId)) {
            delete state.pendingDailyStory;
            saveGame(false);
            return false;
        }

        if (event.id === "clan_fight" && participants.instigator && participants.other) {
            if ([participants.instigator, participants.other].some(cat => cat.rank === "Prisoner") ||
                ClanDiscipline.separated(state, participants.instigator, participants.other)) {
                delete state.pendingDailyStory;
                saveGame(false);
                return false;
            }
            event = StoryEvents.buildClanFight(participants.instigator, participants.other, state.playerCatId).event;
        }
        if (event.id?.startsWith("discipline_") && participants.actor &&
            ClanDiscipline.supervisedKit(participants.actor, state.day)) {
            delete state.pendingDailyStory;
            saveGame(false);
            return false;
        }
        if (event.choices?.some(choice => choice.effects?.some(effect => effect.type === "apprentice_bond"))) {
            event = { ...event, decisionMaker: participants.partner?.id === state.playerCatId ? "partner" : "apprentice" };
        }
        StoryEvents.showStoryEvent(event, participants, (choice, choiceParticipants) => {
            const outcome = StoryEvents.formatText(
                applyStoryChoice(choice, choiceParticipants) || choice.outcome || choice.text ||
                    "The event came to an end.", choiceParticipants
            );
            delete state.pendingDailyStory;
            if (!event.private) logEvent("story", `${event.title} - ${outcome}`);
            saveGame(false);
            render();
            showNotice(outcome);
        });
        return !$("questCard").hidden;
    }

    function showPendingDayEvents() {
        if (!$("questCard").hidden) return true;
        if (state.clanExtinct) return false;
        const giftReveal = state.giftStory?.stage === "reveal" && state.giftStory.nextDay <= state.day;
        return showBorderRecovery() || showBorderRecruitment() ||
            showDeathberryDiscovery() || showVigil() || showApprenticeCeremony() ||
            (giftReveal && advanceGiftStory() && !$("questCard").hidden) ||
            showMedicineDream() || showDisasterPlan() || ClanIncidents.showNightmare() || showNurseryMentorRequest() ||
            ClanIncidents.advance() || ClanIncidents.showPatrolConflict() || advanceDiscipline() || showDailyStory();
    }

    function runCampFlavorEvent() {
        if (!chance(.55)) return;
        const living = livingCats().filter(cat => cat.rank !== "Prisoner");
        if (!living.length) return;
        const c = pick(living);
        const campEvents = [
            `${c.name} found a feather and tucked it beside ${CatPronouns.get(c).possessive} nest.`,
            `${c.name} watched the tree line for a long while, listening to the wind.`,
            `${c.name} helped tidy the shared nests before the evening chill.`,
            `${c.name} returned from a short wander with burrs caught in ${CatPronouns.get(c).possessive} fur.`,
            `${c.name} shared a patch of sun with a clanmate outside ${CatPronouns.get(c).possessive} usual circle.`
        ].map(text => ({ text }));
        const kits = living.filter(cat => cat.rank === "Kit" && !cat.quarantined);
        const playmates = living.filter(cat => cat.rank !== "Kit" && !cat.quarantined);
        if (kits.length && playmates.length) {
            const kit = pick(kits);
            const playmate = pick(playmates);
            campEvents.push({
                text: `${playmate.name} batted a moss ball around for ${kit.name} outside the nursery.`,
                participants: [playmate, kit]
            });
        }
        if (kits.length > 1) {
            const groupSize = rand(2, Math.min(3, kits.length));
            const group = Array.from({ length: groupSize }, () =>
                kits.splice(rand(0, kits.length - 1), 1)[0]);
            const [leader, deputy, healer] = group;
            const names = new Intl.ListFormat("en").format(group.map(kit => kit.name));
            const medicineCat = healer
                ? `${healer.name} played medicine cat, treating imaginary scrapes with bits of moss from ${CatPronouns.get(healer).possessive} nest.`
                : "They appointed a pinecone as their medicine cat.";
            campEvents.push(
                {
                    text: `${leader.name} pretended to be Clan leader, naming ${deputy.name} ${CatPronouns.get(leader).possessive} deputy. ${medicineCat}`,
                    participants: group
                },
                {
                    text: `${names} hid burdock burrs in the apprentices' bedding. Their inability to stifle their giggling made it obvious who the culprits were.`,
                    participants: group, misconduct: true
                }
            );
            const adults = playmates.filter(cat => cat.age >= 12);
            if (adults.length) {
                const adult = pick(adults);
                campEvents.push({
                    text: `${names} trailed ${adult.name} around camp, trying to match every pawstep and mannerism.`,
                    participants: [...group, adult]
                });
            }
        }

        const event = pick(campEvents.filter(entry => !entry.misconduct || entry.participants.every(cat => {
            if (cat.id === state.playerCatId || ClanDiscipline.supervisedKit(cat, state.day)) return false;
            const willingness = ClanDiscipline.aggression(cat, state.day);
            return willingness >= 1 || chance(willingness);
        })));
        if (event.misconduct) {
            for (const cat of event.participants) recordCampMisconduct(cat, "prank");
        }
        if (event.participants) Relationships.strengthenSharedBonds(event.participants);
        logEvent("camp", event.text);
    }

    function autonomousDay() {
        if (state.clanExtinct || showPendingDayEvents()) return;
        const presidingLeader = currentLeader();
        if (presidingLeader && presidingLeader === playerCat()) {
            const ceremony = performLeaderCeremonies(presidingLeader, true);
            if (ceremony) {
                saveGame(false);
                render();
                if (showApprenticeCeremony()) return;
            }
        }
        // Advance daily clock
        state.day++;
        if ((state.day - 1) % ClanWeather.DAYS_PER_SEASON === 0) {
            state.seasonIndex = (state.seasonIndex + 1) % SEASONS.length;
            logEvent("season", `${seasonName()} arrived.`);
        }
        ClanIncidents.advancePrisonSentences();
        for (const cat of livingCats()) {
            const discipline = cat.discipline;
            if (!(discipline?.chores > 0) || cat.quarantined || cat.rank === "Prisoner" ||
                CatConditions.duty(cat, state.day) === "rest" || cat.health < 35 || cat.energy < 20) continue;
            discipline.chores--;
            discipline.lastChoreDay = state.day;
            cat.energy = Math.max(0, cat.energy - (cat.rank === "Elder" || cat.rank === "Kit" ? 2 : 4));
            logEvent("discipline", `${cat.name} sorted bedding in camp as part of a probationary sentence.`);
        }
        for (const cat of livingCats()) {
            if (ClanDiscipline.releaseKitSupervision(state, cat)) {
                logEvent("discipline", `${cat.name} earned an early end to nursery supervision after two weeks without another incident.`);
            }
        }
        ClanSocial.advanceGrudges();
        ClanWeather.advance(state, seasonName(), rand, logEvent);
        scheduleWeatherFlood();
        scheduleHeatWildfire();
        ClanQuirks.daily();
        const disasterOutcome = resolveDisaster();
        const medicineDuty = runMedicineCatDay();
        CatConditions.advanceDay(livingCats(), state.day, logEvent, (cat, event, description) => {
            rememberEvent(cat, event, { importance: 4, description });
        }, recordDeath, ClanWeather.exposureMultiplier(state, seasonName()));
        const footprintsOutcomes = resolvePendingFootprints();
        const cats = livingCats();
        updateCrushEligibility();
        activePredatorRisk();
        state.dayOfMoon++;

        // Update emotional intensity of memories
        updateMemoryFeelings();

        // Gradually fade jealousy and admiration toward neutral.
        cats.forEach(cat => {
            window.SocialReactions.fadeJealousyAdmiration(cat);
        });

        const promotions = [];
        const awaitLeaderCeremony = currentLeader() === playerCat() && canLeadMeeting(playerCat());
        if (state.dayOfMoon >= DAYS_PER_MOON) {
            state.dayOfMoon = 0;
            state.moon += 1;
            advanceMoon(promotions, awaitLeaderCeremony);
        }

        for (const c of cats) {
            const recovery = rand(8, 22);
            const restBonus = state.campRestDay === state.day ? 4 : 0;
            c.energy = clamp(c.energy + (griefAffectsRecovery(c) ? Math.floor(recovery / 2) : recovery) + restBonus, 0, 100);
            c.hunger = clamp(c.hunger + rand(10, 18), 0, 100);
        }

        const hungry = cats.filter(cat => cat.hunger > 35).sort((a, b) =>
            feedingUrgency(b) - feedingUrgency(a) || b.hunger - a.hunger || a.health - b.health);
        const shortHunter = runReliefHunt(cats, hungry, medicineDuty);
        const meals = hungry.slice(0, state.prey);
        state.prey -= meals.length;
        for (const cat of meals) cat.hunger = Math.max(0, cat.hunger - rand(20, 40));
        if (hungry.length > meals.length) {
            const unfed = hungry.length - meals.length;
            logEvent("clan", `${unfed} ${unfed === 1 ? "cat went" : "cats went"} without a meal.`);
            ClanSocial.startFoodDispute(hungry.slice(meals.length), meals);
        }

        cats.forEach(c => {
            if (c.hunger > 75) {
                c.health = clamp(c.health - rand(2, 7), 0, 100);
            } else if (c.health < 100 && c.hunger < 45) {
                c.health = clamp(c.health + rand(1, 4), 0, 100);
            }

            if (!awaitLeaderCeremony && c.health > 0) promoteKit(c, promotions);

            if (!awaitLeaderCeremony && c.health > 0 && ApprenticeExams.isCandidate(c) &&
                c.age >= ClanDiscipline.progressAge(c) && c.warriorExam?.promoteDay <= state.day) {
                graduateApprentice(c);
            }

            if (c.age >= 96 && c.rank === "Warrior" && chance(.08)) {
                c.rank = "Elder";
                logEvent("rank", `${c.name} retired from regular patrols and joined the elders.`);
            }

            if (c.health <= 0) {
                recordDeath(c, `${c.name} died after ${CatPronouns.get(c).possessive} health failed.`);
            }
        });

        deliverPregnancies();
        resolveLeadershipVacancy();
        advanceLeadership();
        recordApprenticeCeremony(promotions);
        advanceMedicineExams();
        const examResults = ApprenticeExams.run({
            cats: livingCats(), day: state.day, available: canPatrol, skill: CatConditions.skill, chance,
            addPrey: amount => { state.prey += amount; },
            remember: rememberEvent, log: logEvent,
            recordContact: cats => CatConditions.recordContact(cats, "patrol", state.day),
            highWater: riverHasHighWater()
        });
        for (const { cat } of examResults) {
            if (cat.id !== state.playerCatId) ApprenticeExams.startPracticeGoal(cat);
            else delete cat.examPracticeGoal;
            if (cat.warriorExam.retryDay) GrowingUp.examFailed(cat);
        }
        const huntingPatrol = new Set(runNpcLeaderDay(shortHunter));
        if (shortHunter) huntingPatrol.add(shortHunter);
        const onDuty = new Set([...huntingPatrol, ...livingCats().filter(cat => medicineDuty.has(cat.id) || ClanDiscipline.hasChores(cat, state.day))]);
        ClanSocial.daily(onDuty);
        for (const cat of livingCats()) {
            if (cat.id !== state.playerCatId && cat.rank !== "Prisoner" && (!onDuty.has(cat) || cat.quarantined)) {
                window.NPC.performNpcActivity(cat);
                if (cat.health <= 0) {
                    recordDeath(cat, `${cat.name} died after ${CatPronouns.get(cat).possessive} health failed.`);
                }
            }
        }

        resolveLeadershipVacancy();
        // Give an apprentice a chance to train each day
        apprenticeTrainingEvent(onDuty);
        updateFamilies();
        GrowingUp.daily(livingCats());
        const clanmateNotices = [...StoryEvents.advanceClanmateCallbacks(), ...advanceNurseryMentorRequests()];
        ClanSocial.validateMentorshipGoals(livingCats());
        if (state.giftStory?.stage === "rumor") advanceGiftStory();
        rollMedicineDream();
        rollLeaderDream();

        runCampFlavorEvent();

        if (state.prey < 5 && chance(.45)) {
            logEvent("clan", "Several cats have begun to worry about the shrinking prey stores.");
        }

        checkBorderRecovery();
        if (state.borderRecovery?.choosePov) {
            state.playerCatId = null;
        } else if (!getCat(state.playerCatId)) {
            state.playerCatId = livingCats()[0]?.id || null;
        }

        if (!getCat(selectedCatId)) {
            selectedCatId = state.playerCatId;
        }

        if (!livingCats().length) {
            state.clanExtinct = true;
            logEvent("ending", CLAN_ENDING);
            saveGame(false);
            render();
            showNotice([disasterOutcome, ...footprintsOutcomes, CLAN_ENDING].filter(Boolean).join(" "));
            return;
        }

        if (!state.borderRecovery?.choosePov) prepareDailyStory();
        showPendingDayEvents();
        saveGame(false);
        render();

        const playerExam = examResults.find(result => result.cat.id === state.playerCatId);
        showNotice([disasterOutcome, ...footprintsOutcomes, ...clanmateNotices, playerExam?.description].filter(Boolean).join(" ") ||
            `Day advanced. ${seasonName()} · Day ${state.day}. Your cats lived through another day.`);
    }

    function assignMentor(apprenticeId) {
        const apprentice = getCat(apprenticeId);

        if (!apprentice || apprentice.rank !== "Apprentice") {
            showNotice("Only apprentices can be assigned a mentor.");
            return;
        }
        if (apprentice.medicineTrack) {
            showNotice("This apprentice is training as a medicine cat.");
            return;
        }

        const cats = livingCats();
        const nursery = queenDutyCats(cats);
        const mentors = cats.filter(c =>
            c.id !== apprentice.id && !nursery.has(c) &&
            ["Warrior", "Leader", "Deputy"].includes(c.rank)
        );

        if (!mentors.length) {
            showNotice("There are no eligible mentors in the clan.");
            return;
        }

        const options = mentors
            .map(c => `${c.name} (${c.id})`)
            .join("\n");

        const choice = prompt(
            `Choose a mentor for ${apprentice.name}.\nEnter a mentor's name:\n\n${options}`
        );

        if (!choice) return;

        const mentor = mentors.find(
            c => c.name.toLowerCase() === choice.trim().toLowerCase()
        );

        if (!mentor) {
            showNotice("No eligible mentor found with that name.");
            return;
        }

        apprentice.mentorId = mentor.id;
        if (apprentice.nurseryMentorship?.originalMentorId === mentor.id) delete apprentice.nurseryMentorship;
        Relationships.refreshRivalries(livingCats(), clanHistoryCats(), state.day);

        logEvent(
            "training",
            `${mentor.name} became ${apprentice.name}'s mentor.`
        );

        saveGame(false);
        render();
        showNotice(`${mentor.name} is now mentoring ${apprentice.name}.`);
    }

    function medicineExamSupervisor(cat, cats = livingCats()) {
        return MedicineExams.supervisor(cat, cats, canPatrol);
    }

    function medicineExamStatus(cat) {
        if (MedicineExams.canAttempt(cat, state.day)) {
            if (!canPatrol(cat)) return "Needs to recover before taking the exam.";
            if (!medicineExamSupervisor(cat)) return "Waiting for an available supervisor.";
        }
        return MedicineExams.status(cat, state.day);
    }

    function recordMedicineExam(cat, supervisor, result) {
        const description = MedicineExams.finish(cat, supervisor, result, state.day);
        if (result.passed) cat.respect = Math.min(100, (cat.respect ?? 50) + 4);
        rememberEvent(cat, "medicine_cat_exam", { description, importance: 3, participants: [supervisor.id] });
        logEvent("exam", description);
        if (!result.passed) GrowingUp.examFailed(cat);
        return description;
    }

    function showMedicineApprenticeQuiz() {
        const cat = playerCat();
        if (!cat || !$("questCard").hidden || !MedicineExams.canAttempt(cat, state.day) || !canPatrol(cat)) return;
        const supervisor = medicineExamSupervisor(cat);
        if (!supervisor) return;

        const cases = MedicineExams.questions();
        const exam = cat.medicineExam ??= {};
        const answers = exam.answers ??= [];
        delete exam.retryDay;
        const current = cases[answers.length];
        const herbs = [...ClanHerbs.medicinal];
        const choices = [];
        while (herbs.length) {
            const [herb] = herbs.splice(rand(0, herbs.length - 1), 1);
            choices.push({ id: herb.id, text: herb.name });
        }
        StoryEvents.showStoryEvent({
            title: "Medicine Cat Exam",
            description: `${supervisor.name} asks ${cat.name} question ${answers.length + 1} of ${cases.length}. Which remedy would you use for ${current.name.toLowerCase()}?`,
            decisionMaker: "apprentice",
            choices: [...choices, { id: "pause", text: "Finish later" }]
        }, { apprentice: cat, supervisor }, choice => {
            if (choice.id !== "pause") answers.push(choice.id);
            if (choice.id !== "pause" && answers.length < cases.length) {
                saveGame(false);
                showMedicineApprenticeQuiz();
                return;
            }
            let notice = "You can resume the herb quiz from your apprentice profile.";
            if (choice.id !== "pause") {
                const result = MedicineExams.quizResult(answers);
                notice = recordMedicineExam(cat, supervisor, result);
                if (result.review) notice += ` Review: ${result.review}.`;
            }
            saveGame(false);
            switchView("clan");
            render();
            showNotice(notice);
        });
    }

    function advanceMedicineExams() {
        const cats = livingCats();
        const healers = cats.filter(cat => cat.rank === "Medicine Cat" && !cat.quarantined);
        for (const cat of cats.filter(MedicineExams.isCandidate)) {
            if (cat.medicineExam?.promoteDay <= state.day) {
                const supervisor = cats.find(other => other.id === cat.medicineExam.supervisorId && !other.quarantined &&
                    (other.rank === "Medicine Cat" || other.rank === "Leader"));
                const mentor = healers.find(healer => healer.id === cat.mentorId);
                const escort = [...new Set([mentor, supervisor, ...healers].filter(Boolean))];
                graduateApprentice(cat, escort);
            } else if (cat.id !== state.playerCatId && MedicineExams.canAttempt(cat, state.day) && canPatrol(cat)) {
                const supervisor = medicineExamSupervisor(cat, cats);
                if (!supervisor) continue;
                const result = MedicineExams.practicalResult(cat);
                if (result.caughtPrey) state.prey++;
                recordMedicineExam(cat, supervisor, result);
            }
        }
    }

    function graduateApprentice(cat, escort = [], ceremony) {
        const formerName = cat.name;
        const mentor = getCat(cat.mentorId);
        cat.rank = cat.medicineTrack ? "Medicine Cat" : "Warrior";
        if (cat.medicineTrack || /paw$/i.test(cat.name)) {
            cat.name = `${cat.name.replace(/paw$/i, "")}${pick(NAMES.suffixes)}`;
        }
        if (cat.mentorId) cat.formerMentorId = cat.mentorId;
        delete cat.nurseryMentorship;
        if (!cat.medicineTrack) delete cat.mentorId;
        delete cat.warriorExam;
        delete cat.examPracticeGoal;
        delete cat.medicineExam;
        ClanSocial.mentorGraduation(mentor, cat);
        if (cat.medicineTrack) {
            adjustFaith(cat, 4);
            const companions = new Intl.ListFormat("en").format(escort.map(other => other.name));
            const visit = companions ? `went to Moonpool Hollow with ${companions}` : "went to Moonpool Hollow alone";
            const description = `${formerName} ${visit} and received the full medicine cat name ${cat.name}.`;
            recordCatEvent("medicine_cat_ceremony", [cat, ...escort], { description, importance: 4 });
            logEvent("rank", description);
            GrowingUp.graduated(cat);
            return;
        }
        const newName = formerName === cat.name ? "" : `, and took the name ${cat.name}`;
        const speaker = ceremony?.speaker;
        const description = speaker ? `${speaker.name} called ${formerName} forward and named ${cat.name} a warrior${ceremony.honor ?
            `, honoring ${CatPronouns.get(cat).possessive} ${ceremony.honor}` : ""}.` :
            `${formerName} completed ${CatPronouns.get(cat).possessive} training, became a ${cat.rank.toLowerCase()}${newName}.`;
        if (speaker) recordCatEvent("warrior_ceremony", [speaker, cat, mentor].filter(Boolean), { description, importance: 4 });
        logEvent("rank", description);
        GrowingUp.graduated(cat);
    }


    function changeRank(id) {
        const c = getCat(id);
        if (!c) return;
        if (c.rank === "Prisoner") {
            showNotice(`${c.name} is confined to camp until Day ${c.prisonUntilDay}.`);
            return;
        }
        if (c.medicineExam?.promoteDay) {
            showNotice(`${c.name} is awaiting the naming ceremony at Moonpool Hollow.`);
            return;
        }

        const player = playerCat();
        const canAppointDeputy = deputyCandidates(player).includes(c);
        const options = RANKS.filter(r =>
            (c.rank !== "Kit" || c.age >= ClanDiscipline.progressAge(c) || r === "Kit") &&
            (c.rank !== "Apprentice" || r === "Apprentice") &&
            (r !== "Queen" || c.rank === "Queen") &&
            (r !== "Leader" || c.rank === "Leader" || !currentLeader()) &&
            (r !== "Deputy" || c.rank === "Deputy" || canAppointDeputy) &&
            !(c.age < 6 && r !== "Kit") &&
            !(c.age >= 6 && c.age < 12 && !["Apprentice", "Kit"].includes(r))
        );
        if (canChooseMedicineApprentice(player) && medicineApprenticeCandidates(true).includes(c)) {
            options.push(MEDICINE_APPRENTICE_RANK);
        }

        const next = prompt(
            `Change ${c.name}'s rank. Available ranks: ${options.join(", ")}\nEnter a rank exactly:`,
            rankLabel(c)
        );

        if (!next) return;

        const normalized = options.find(
            r => r.toLowerCase() === next.trim().toLowerCase()
        );

        if (!normalized) {
            showNotice("That rank isn't available for this cat.");
            return;
        }

        if (normalized === MEDICINE_APPRENTICE_RANK) {
            handleMedicineAction("apprentice", c.id);
            return;
        }
        if (normalized === "Deputy" && c.rank !== "Deputy") {
            if (!$("questCard").hidden) return;
            const message = chooseDeputy(player, c);
            if (!message) return;
            saveGame(false);
            render();
            showNotice(message);
            return;
        }
        if (c.rank === "Medicine Cat" && normalized !== c.rank) delete c.reservedMedicineKitId;
        if (c.medicineTrack && (c.rank === "Apprentice" || normalized === "Apprentice")) {
            delete c.medicineTrack;
            delete c.mentorId;
            delete c.medicineExam;
            delete c.nurseryMentorship;
        }
        if (normalized !== "Apprentice") delete c.nurseryMentorship;
        if (normalized === "Leader" && c.rank !== "Leader") installLeader(c);
        else c.rank = normalized;
        updateQueenRanks();
        Relationships.refreshRivalries(livingCats(), clanHistoryCats(), state.day);
        logEvent("rank", `${c.name} is now recognized as ${c.rank.toLowerCase()}.`);
        resolveLeadershipVacancy();
        saveGame(false);
        render();
    }

    function saveGame(show = true) {
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify(state));

            if (show) {
                showNotice("Game saved in this browser.");
            }
        } catch (err) {
            if (show) {
                showNotice("Save failed. Your browser may have storage disabled.");
            }
        }
    }

    function applyMedicineApprenticeLimit(cats) {
        const apprentices = cats.filter(cat => cat.rank === "Apprentice" && cat.medicineTrack)
            .sort((a, b) => b.age - a.age);
        for (const cat of apprentices.slice(MEDICINE_APPRENTICE_LIMIT)) {
            delete cat.medicineTrack;
            delete cat.mentorId;
            delete cat.medicineExam;
            logEvent("training", `${cat.name} returned to warrior training because the medicine cat apprentice slots were filled.`);
        }

        let openSlots = Math.max(0, MEDICINE_APPRENTICE_LIMIT - apprentices.length);
        const reservedIds = new Set();
        for (const healer of cats.filter(cat => cat.rank === "Medicine Cat" && cat.reservedMedicineKitId)) {
            const kit = reservedMedicineKit(healer);
            if (!kit || medicineApprentice(healer) || reservedIds.has(kit.id) || openSlots === 0) {
                delete healer.reservedMedicineKitId;
            } else {
                reservedIds.add(kit.id);
                openSlots--;
            }
        }
    }


    function loadGame() {
        try {
            const raw = localStorage.getItem(SAVE_KEY);
            if (!raw) return false;

            const loaded = JSON.parse(raw);

            if (!loaded || !Array.isArray(loaded.cats) || !loaded.version) {
                return false;
            }
            const previousVersion = loaded.version;
            loaded.version = Math.max(previousVersion, SAVE_VERSION);
            loaded.predatorRisk ??= null;
            loaded.pendingFootprints ??= [];
            loaded.pendingVigils ??= [];
            loaded.exiledCats ??= [];
            loaded.herbInventory = ClanHerbs.normalize(loaded.herbs ?? 3, loaded.herbInventory);
            delete loaded.herbs;
            loaded.medicineDream ??= null;
            loaded.disaster ??= null;
            loaded.nextDreamDay ??= loaded.day + 1;

            const legacyDeaths = loaded.cats.filter(cat => cat.alive === false).reverse();
            const archivedCats = [...(loaded.starClan ?? []), ...legacyDeaths];
            loaded.starClan = archivedCats.slice(0, STARCLAN_LIMIT);
            loaded.cats = loaded.cats.filter(cat => cat.alive !== false);
            const historyCats = [...loaded.cats, ...loaded.starClan];
            const legacyCache = loaded.herbInventory.deathberries;
            const healers = loaded.cats.filter(cat => cat.rank === "Medicine Cat");
            const cacheOwner = healers.find(cat => cat.id === loaded.playerCatId) ?? healers[0];
            if (legacyCache > 0 && cacheOwner) {
                cacheOwner.deathberryCache = (cacheOwner.deathberryCache ?? 0) + legacyCache;
                delete loaded.herbInventory.deathberries;
            }

            // Fill in defaults for stats added in newer versions.
            historyCats.forEach(cat => {
                if (previousVersion < 4 && cat.age < 6 && cat.adoptedDay == null && cat.parents?.length === 2) {
                    // Biological litters in older saves recorded the birth parent first.
                    cat.nursingParentId ??= cat.parents[0];
                }
                cat.senses = SensoryAccess.normalizeSenses(cat.senses);
                if (!SensoryAccess.cueOptions(cat).includes(cat.preferredCue)) delete cat.preferredCue;
                if (!PERSONALITIES.includes(cat.secondaryPersonality) || cat.secondaryPersonality === cat.personality) {
                    cat.secondaryPersonality = null;
                }
                cat.fertility ??= rand(60, 90);
                cat.lastBreedingAttemptDay ??= null;
                if (cat.lastLitterDay == null) {
                    const birthDays = historyCats
                        .filter(child => child.parents?.includes(cat.id) && Number.isFinite(child.bornDay))
                        .map(child => child.bornDay);
                    cat.lastLitterDay = birthDays.length ? Math.max(...birthDays) : null;
                }
                // Let cats remember
                if (!Array.isArray(cat.memories)) {
                    cat.memories = [];
                }
                if (cat.attractionToMales === undefined) {
                    cat.attractionToMales = rand(0, 100);
                }
                if (cat.attractionToFemales === undefined) {
                    cat.attractionToFemales = rand(0, 100);
                }
                if (cat.respect === undefined) cat.respect = 50;
                if (cat.trust === undefined) cat.trust = 50;
                if (cat.faith === undefined) cat.faith = 50;
                if (!cat.eyeColor) {
                    cat.eyeColor = pick(["blue", "green", "amber", "gold", "copper"])
                }
                if (!cat.coatShade && cat.genes) {
                    const catTraits = phenotype(cat.genes);
                    cat.coatShade = CatRenderer.chooseCoatColor(catTraits.base);
                }
                if (!cat.relationships || typeof cat.relationships !== "object") {
                    cat.relationships = {};
                }

                // Cats remember relationships
                if (!Array.isArray(cat.relationships.crushes)) {
                    cat.relationships.crushes = [];
                }

                if (!Array.isArray(cat.relationships.knownCrushes)) {
                    cat.relationships.knownCrushes = [];
                }

                if (!Array.isArray(cat.relationships.knownGossip)) {
                    cat.relationships.knownGossip = [];
                }

                if (!Array.isArray(cat.relationships.bestFriends)) {
                    cat.relationships.bestFriends = [];
                }

                if (!Array.isArray(cat.relationships.mates)) {
                    cat.relationships.mates = [];
                }
            });

            if (Array.isArray(loaded.log)) {
                // Older saves logged a patrol's herb haul separately as well.
                const patrols = loaded.log.filter(event => event.type === "patrol");
                loaded.log = loaded.log.filter(event => event.type !== "herbs" || !patrols.some(patrol =>
                    patrol.day === event.day && patrol.season === event.season &&
                    (patrol.text === event.text || patrol.text?.startsWith(`${event.text} `))));
            }
            state = loaded;
            updateQueenRanks();
            Relationships.migrateLegacyRivalries(historyCats, state.day);
            const cats = livingCats();
            if (previousVersion < 6) Relationships.restoreFightGrudges(cats, state.day);
            if (previousVersion < 7) {
                // Older fights could report a fracture that the condition system refused to add.
                for (const cat of cats) {
                    if (cat.memories.some(memory => memory.event === "clan_fight" && memory.day === state.day &&
                        memory.description?.includes(` ${cat.name} came away with a broken leg.`))) {
                        CatConditions.add(cat, "brokenLeg", state.day, logEvent);
                    }
                }
            }
            applyMedicineApprenticeLimit(cats);
            const livingIds = new Set(cats.map(cat => cat.id));
            const deathsById = new Map(archivedCats.map(cat => [cat.id, cat]));
            for (const cat of cats) {
                // Extend active cooldowns saved when the same durations were measured in days.
                if (romanceWait(cat) && !cat.relationships.mates.length) {
                    for (const memory of cat.memories) {
                        const death = memory.event === "clan_loss" &&
                            /kept vigil beside (?:their|her|his) mate\.$/.test(memory.description ?? "");
                        if (!death && memory.event !== "mates_separated") continue;
                        const reason = death ? "death" : "breakup";
                        if (memory.day + romanceCooldownMoons(cat, reason) === cat.romanceReadyDay) {
                            startRomanceCooldown(cat, reason, memory.day);
                            break;
                        }
                    }
                }
                for (const mateId of cat.relationships.mates) {
                    if (livingIds.has(mateId)) continue;
                    const death = deathsById.get(mateId);
                    const deathDay = death?.deathDay ?? (death && loaded.log?.find(event =>
                        event.type === "loss" && event.text.startsWith(`${death.name} died`))?.day);
                    if (Number.isFinite(deathDay)) endMateTie(cat, mateId, "death", deathDay);
                    else cat.relationships.mates = cat.relationships.mates.filter(id => id !== mateId);
                }
                if (!cat.relationships.mates.length && cat.romanceReadyDay == null) {
                    const separation = cat.memories.findLast(memory => memory.event === "mates_separated");
                    if (Number.isFinite(separation?.day)) startRomanceCooldown(cat, "breakup", separation.day);
                }
            }
            updateCrushEligibility();
            return true;
        } catch (err) {
            return false;
        }
    }


    function exportSave() {
        const blob = new Blob(
            [JSON.stringify(state, null, 2)],
            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");

        a.href = url;
        a.download = "winterclan-save.json";
        a.click();

        URL.revokeObjectURL(url);
        showNotice("Save exported as a JSON file.");
    }

    function resetGame() {
        if (!confirm("Start a brand-new clan? This replaces the save stored in this browser. Export your save first if you want to keep it.")) {
            return;
        }

        localStorage.removeItem(SAVE_KEY);
        selectedCatId = null;
        clanProfileOpen = false;
        profileView = {};

        initialState();

        // Show the character creator again for the new game.
        $("creatorOverlay").classList.add("open");

        selectedCatId = state.playerCatId;
        render();
        showNotice("Create your new cat to begin.");
    }

    function switchView(view) {
        selectedView = view;
        if (view !== "clan") {
            rosterPortraitObserver?.disconnect();
            rosterPortraitObserver = undefined;
        }

        document.querySelectorAll(".tab").forEach(b => {
            const active = b.dataset.view === view;
            b.classList.toggle("active", active);
            if (active) b.setAttribute("aria-current", "page");
            else b.removeAttribute("aria-current");
        });

        document.querySelectorAll(".view").forEach(v => {
            v.classList.toggle("active", v.id === `view-${view}`);
        });

        if (view === "clan") renderRoster();
        if (view === "breeding") renderBreeding();
        if (view === "territory") renderTerritory();
        if (view === "medicine") renderMedicineDen();
        if (view === "starclan") renderStarClan();
    }

    function bindEvents() {
        bindCreatorPersonalities();
        $("creatorForm").addEventListener("submit", createPlayerCat);

        document.querySelectorAll(".tab").forEach(b => {
            b.addEventListener("click", () => {
                const view = b.dataset.view;
                if (view === "clan" && selectedView === "clan") clanProfileOpen = false;
                switchView(view);
            });
        });

        document.querySelectorAll("[data-jump]").forEach(b => {
            b.addEventListener("click", () => switchView(b.dataset.jump));
        });

        $("advanceDayBtn").addEventListener("click", autonomousDay);
        $("foodForecast").addEventListener("click", () => switchView("territory"));
        $("campRestBtn").addEventListener("click", toggleCampRest);
        $("vigilBtn").addEventListener("click", showVigil);
        $("leaderDuties").addEventListener("click", handleLeaderAction);
        $("appointDeputyBtn").addEventListener("click", () => {
            if (!$("questCard").hidden) return;
            const message = chooseDeputy(playerCat(), getCat($("deputyCandidate").value));
            if (!message) return;
            saveGame(false);
            render();
            showNotice(message);
        });
        $("appointLeaderBtn").addEventListener("click", () => {
            const message = appointLeader(playerCat(), getCat($("leaderCandidate").value));
            if (!message) return;
            saveGame(false);
            render();
            showNotice(message);
        });
        $("rankFilter").addEventListener("change", renderRoster);
        $("parentA").addEventListener("change", updateBreedingPreview);
        $("parentB").addEventListener("change", updateBreedingPreview);
        $("breedBtn").addEventListener("click", breedLitter);
        $("trainBtn").addEventListener("click", trainPlayer);
        $("socialBtn").addEventListener("click", chooseClanmate);
        $("clanmatePickerForm").addEventListener("submit", event => {
            event.preventDefault();
            const clanmateId = $("clanmateChoice").value;
            $("clanmatePicker").close();
            socializePlayer(clanmateId);
        });
        $("clanmatePickerCancel").addEventListener("click", () => $("clanmatePicker").close());
        $("restBtn").addEventListener("click", restPlayer);
        $("saveBtn").addEventListener("click", () => saveGame(true));
        $("exportBtn").addEventListener("click", exportSave);
        $("resetBtn").addEventListener("click", resetGame);

        $("clearLogBtn").addEventListener("click", () => {
            if (confirm("Clear the visible chronicle? This does not affect the cats.")) {
                state.log = [];
                renderChronicle();
            }
        });

        document.body.addEventListener("click", e => {
            const patrolInvestigation = e.target.closest("[data-patrol-investigation]");
            if (patrolInvestigation) {
                if ($("questCard").hidden) {
                    ClanIncidents.openPatrolInvestigation(playerCat(), patrolInvestigation.dataset.patrolInvestigation);
                }
                return;
            }
            if (e.target.closest("[data-patrol-confession]")) {
                if ($("questCard").hidden && playerCat()) ClanIncidents.confessPatrolIncident(playerCat());
                return;
            }
            const familyAction = e.target.closest("[data-family-planning]");
            if (familyAction) {
                handleFamilyPlanning(familyAction.dataset.familyPlanning, familyAction.dataset.mate);
                return;
            }
            const adoption = e.target.closest("#discussAdoption, #adoptRescuedKit");
            if (adoption) {
                discussAdoption(adoption.id === "adoptRescuedKit");
                return;
            }
            if (e.target.closest("#medicineExamBtn")) {
                showMedicineApprenticeQuiz();
                return;
            }
            const clanmate = e.target.closest("[data-spend-time]");
            if (clanmate) {
                socializePlayer(clanmate.dataset.spendTime, true);
                return;
            }
            const shortHuntButton = e.target.closest("[data-short-hunt]");
            if (shortHuntButton) {
                runShortHunt(shortHuntButton.dataset.shortHunt);
                return;
            }
            const medicineAction = e.target.closest("[data-medicine-action]");
            if (medicineAction) {
                handleMedicineAction(medicineAction.dataset.medicineAction, medicineAction.dataset.patient, medicineAction.dataset.condition);
                return;
            }
            const profileButton = e.target.closest(
                "[data-profile-tab], [data-profile-filter], [data-profile-shared], [data-profile-show-all]"
            );
            if (profileButton) {
                const { profileTab, profileFilter, profileShared } = profileButton.dataset;
                if (profileTab) {
                    profileView.tab = profileTab;
                    if (profileTab === "memories") profileView.shared = "";
                } else if (profileFilter) {
                    profileView.filter = profileFilter;
                } else if (profileShared !== undefined) {
                    profileView.tab = "memories";
                    profileView.shared = profileShared;
                } else {
                    profileView.showAll = !profileView.showAll;
                }
                renderRoster();
                const focusTarget = profileTab ? `[data-profile-tab="${profileTab}"]` :
                    profileFilter ? `[data-profile-filter="${profileFilter}"]` :
                    profileShared !== undefined ? "#profilePanel" : "[data-profile-show-all]";
                $("catDetails").querySelector(focusTarget)?.focus();
                return;
            }

            if (e.target.closest("[data-profile-back]")) {
                clanProfileOpen = false;
                renderRoster();
                const cards = Array.from($("catRoster").querySelectorAll("[data-select-cat]"));
                const previousCard = cards.find(card => card.dataset.selectCat === selectedCatId);
                (previousCard || $("rankFilter")).focus();
                return;
            }

            const profileLink = e.target.closest("[data-select-cat], [data-open-cat]");
            if (profileLink) {
                const { selectCat, openCat } = profileLink.dataset;
                selectedCatId = selectCat ?? openCat;
                clanProfileOpen = true;
                profileView = {};
                switchView("clan");
                if (selectCat) renderCamp();
                const heading = $("catProfileName");
                heading?.scrollIntoView({ block: "nearest" });
                heading?.focus({ preventScroll: true });
                return;
            }

            const play = e.target.closest("[data-play-as]");

            if (play) {
                state.playerCatId = play.dataset.playAs;
                selectedCatId = state.playerCatId;

                const c = getCat(state.playerCatId);

                if (c) {
                    showNotice(`You are now following ${c.name}.`);
                }

                render();
            }

            const mentorBtn = e.target.closest("[data-assign-mentor]");
            if (mentorBtn) {
                assignMentor(mentorBtn.dataset.assignMentor);
            }

            const promote = e.target.closest("[data-promote]");

            if (promote) {
                changeRank(promote.dataset.promote);
            }

            const patrol = e.target.closest("[data-patrol]");

            if (patrol) {
                runPatrol(patrol.dataset.patrol);
            }
        });
        $("adoptionPanel").addEventListener("change", updateAdoptionActions);
        $("familyPlanning").addEventListener("change", event => {
            const cat = playerCat();
            if (!cat || event.target.id !== "familyPreference") return;
            const preference = event.target.value;
            if (!["", "want_kits", "no_kits"].includes(preference)) return;
            cat.familyPreference = preference;
            if (preference === "want_kits") cat.familyGoalDay ??= state.day;
            else delete cat.familyGoalDay;
            saveGame(false);
        });
        $("catDetails").addEventListener("change", event => {
            if (event.target.id !== "preferredSensoryCue") return;
            const cat = playerCat();
            const cue = event.target.value;
            if (!cat || cat !== selectedCat() || !SensoryAccess.cueOptions(cat).includes(cue)) return;
            cat.preferredCue = cue;
            saveGame(false);
        });
    }

    // Load JSON data before creating any cats
    await loadNameData();

    initializeRelationships();

    const hasSavedGame = loadGame();

    if (!hasSavedGame) {
        initialState();
        $("creatorOverlay").classList.add("open");
    } else if (resolveLeadershipVacancy()) {
        saveGame(false);
    }

    initializeNpcAI();
    initializeStoryEvents();
    ClanQuirks.initialize({ getState: () => state, expectedMeals, rand, chance, relationship, rememberEvent, logEvent, startGiftStory });
    initializeSocialReactions();
    initializeGossip();
    ClanSocial.initialize({
        state: () => state, cats: livingCats, relationship, chance, rand, expectedMeals, skill: CatConditions.skill,
        remember: recordCatEvent, rememberEvent, isGivingSpace: StoryEvents.isGivingSpace,
        contact: cats => CatConditions.recordContact(cats, "conversation", state.day)
    });
    ClanIncidents.initialize({
        state: () => state, cats: livingCats, getCat, clamp, pick, chance, relationship, setRelationship, save: () => saveGame(false),
        areCloseRelatives, needsIsolation, apprentice: medicineApprentice, canTakeApprentice: canChooseMedicineApprentice,
        transferApprentice: assignMedicineApprentice, rememberEvent, recordDeath, log: logEvent,
        grievance: Relationships.recordGrievance, resolveGrievance: Relationships.resolveGrievance,
        reassignDuties: removeClanDuties,
        afterDeath(patient) {
            resolveLeadershipVacancy();
            if (selectedCatId === patient.id) selectedCatId = state.playerCatId;
        },
        scene(title, description, actor, choices, resolve) {
            const returnView = selectedView;
            StoryEvents.showStoryEvent({ title, description, choices, decisionMaker: "actor" }, { actor }, choice => {
                switchView(returnView);
                const message = resolve(choice.id);
                saveGame(false);
                render();
                if (message) showNotice(message);
            });
        }
    });
    selectedCatId = state.playerCatId || livingCats()[0]?.id || null;

    bindEvents();
    render();
    showPendingDayEvents();
})();
