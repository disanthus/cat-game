window.ClanIncidents = (() => {
    let game;
    const reviewDays = 8;
    const conflictCooldown = 90;
    const patrolConflictBaseChance = .01;
    const patrolConflictMaxChance = .05;
    const patrolFatalChanceByFights = [.64, .70, .76, .82, .88];
    const patrolFatalChanceMin = .52;
    const patrolFatalChanceMax = .95;
    const patrolGrievanceMotives = {
        proud: { causes: ["public_insult", "unfair_accusation", "unfair_medicine_den_accusation"], reason: "The humiliation still stung." },
        loyal: { causes: ["betrayal_of_care", "hurtful_rumor", "patrol_death"], reason: "The betrayal was hard to forgive." },
        ambitious: { causes: ["patrol_credit", "unfair_accusation"], reason: "It still felt like being deliberately undermined." }
    };
    const investigationWindow = 60;
    const suspicionDecayStart = 180;

    function initialize(dependencies) {
        game = dependencies;
    }

    function incidents() {
        return Object.values(game.state().deathberryIncidents ?? {});
    }

    function patrolConflict(incident) {
        return incident.kind === "patrol_conflict";
    }

    function adjust(cat, stat, amount) {
        cat[stat] = game.clamp((cat[stat] ?? 50) + amount, 0, 100);
    }

    function privateMemory(cat, event, incident, description, importance = 4) {
        game.rememberEvent(cat, event, {
            description, importance, incidentId: incident.id, privateOwnerId: cat.id,
            participants: [incident.patientId, incident.healerId].filter(id => id !== cat.id)
        });
    }

    function trained(cat) {
        return cat.rank === "Medicine Cat" || (cat.rank === "Apprentice" && cat.medicineTrack);
    }

    function eligible(healer, patient) {
        const state = game.state();
        return healer?.alive && healer.id === state.playerCatId && healer.rank === "Medicine Cat" &&
            healer.health >= 35 && !healer.quarantined && patient?.alive && patient !== healer &&
            game.needsIsolation(patient) && CatConditions.careActionsLeft(healer, state.day) > 0 &&
            healer.deathberryCache > 0 && !oversight(healer) && !state.pendingPatrolConflict &&
            !incidents().some(incident => patrolConflict(incident) && incident.publicDay == null && !incident.dormant);
    }

    function severeDiagnosed(patient) {
        return (patient.conditions ?? []).some(condition => condition.severity === "severe" &&
            condition.stageDay <= game.state().day && condition.diagnosedSeverity === condition.severity &&
            condition.diagnosedStageDay === condition.stageDay);
    }

    function canAskWishes(healer, patient) {
        return healer !== patient && patient.age >= 6 && healer.health >= 35 && !healer.quarantined &&
            severeDiagnosed(patient) && !patient.careWishes?.[healer.id];
    }

    function askWishes(healer, patient) {
        if (!canAskWishes(healer, patient)) return;
        game.scene("A Quiet Moment in the Den", `${healer.name} sits beside ${patient.name} and asks how to help ${CatPronouns.get(patient).object}.`,
            healer, [{ id: "listen", text: `Listen to ${CatPronouns.get(patient).possessive} wishes` }, { id: "wait", text: `Give ${CatPronouns.get(patient).object} some space` }], choice => {
                if (choice !== "listen") return;
                const open = game.relationship(patient, healer) >= 25;
                const wantsRelief = open && game.chance(["bold", "proud", "independent"].includes(patient.personality) ? .55 : .3);
                const words = wantsRelief ? `said that if there was no easing the pain, ${CatPronouns.get(patient).subject} wanted it to end` :
                    open ? "asked for rest and continued care" : `wasn't ready to talk about ${CatPronouns.get(patient).possessive} wishes`;
                const description = `${patient.name} ${words}.`;
                (patient.careWishes ??= {})[healer.id] = { day: game.state().day, wantsRelief };
                game.rememberEvent(healer, "heard_a_patients_wishes", {
                    description, importance: 4, privateOwnerId: healer.id, participants: [patient.id]
                });
                return description;
            });
    }

    function concern(incident, cat) {
        return incident.concerns[cat.id] ??= { suspicion: 0, heard: {} };
    }

    function hear(incident, listener, sourceId) {
        const account = incident.accounts[sourceId];
        if (!account) return false;
        const entry = concern(incident, listener);
        if (entry.heard[sourceId] >= account.weight) return false;

        entry.suspicion = Math.min(5, entry.suspicion + account.weight - (entry.heard[sourceId] ?? 0));
        entry.heard[sourceId] = account.weight;
        if (!patrolConflict(incident) && (!incident.dormant || account.direct)) {
            incident.reviewUntil = game.state().day + reviewDays;
            incident.dormant = false;
        }
        if (patrolConflict(incident) && account.direct) incident.dormant = false;
        if (!patrolConflict(incident)) recordHealerRequest(incident, listener);
        return true;
    }

    function observe(incident, witness, observation, weight, direct = false) {
        incident.accounts[witness.id] = { observation, weight, direct };
        hear(incident, witness, witness.id);
        if (weight >= 2) privateMemory(witness, patrolConflict(incident) ? "patrol_death_witness" : "medicine_den_witness",
            incident, observation);
    }

    function closeLossTie(cat, patient) {
        if (!patient) return null;
        if (cat.relationships.mates?.includes(patient.id) || patient.relationships.mates?.includes(cat.id) ||
            game.areCloseRelatives(cat, patient)) return "family";
        if (cat.relationships.bestFriends?.includes(patient.id) || patient.relationships.bestFriends?.includes(cat.id)) {
            return "bestFriend";
        }
        return null;
    }

    function canTakePart(cat, playerId) {
        return cat?.alive && cat.rank !== "Prisoner" && (cat.id !== playerId || cat.rank === "Warrior") && cat.age >= 12 &&
            !cat.quarantined && !cat.pregnancy && cat.health >= 40;
    }

    function isRecentPublicGrievance(entry, day) {
        return !entry.privateOwnerId && day - entry.day >= 2 && day - entry.day <= 45;
    }

    function hasSevereConflict(actor, target) {
        const grudge = Relationships.grudgeWith(actor, target);
        const day = game.state().day;
        return grudge?.distrust >= 3 && game.relationship(actor, target) <= -45 &&
            grudge.grievances.some(entry => isRecentPublicGrievance(entry, day));
    }

    function considerPatrolConflict(patrol) {
        const state = game.state();
        if (state.pendingPatrolConflict || state.day < (state.nextPatrolConflictDay ?? 0) ||
            state.lastPatrolConflictRollDay === state.day ||
            incidents().some(incident => incident.publicDay == null && !incident.dormant)) return;
        const patrolmates = patrol.filter(cat => canTakePart(cat, state.playerCatId));
        let candidate;
        for (const actor of patrolmates) {
            for (const target of patrolmates) {
                if (target === actor || target.id === state.playerCatId || ClanDiscipline.separated(state, actor, target) ||
                    !hasSevereConflict(actor, target)) continue;
                const fights = Relationships.fightsStartedAgainst(actor, target);
                const chance = Math.min(patrolConflictMaxChance, patrolConflictBaseChance * (1 + fights));
                if (!candidate || chance > candidate.chance) candidate = { actor, target, chance };
            }
        }
        if (!candidate) return;
        const { actor, target, chance } = candidate;
        state.lastPatrolConflictRollDay = state.day;
        if (!game.chance(chance) || ClanQuirks.conflictMotive(actor, target) !== "settle_old_score") return;
        state.pendingPatrolConflict = {
            actorId: actor.id, targetId: target.id, motive: "settle_old_score",
            patrolIds: patrol.map(cat => cat.id),
            witnessId: patrol.find(cat => cat !== actor && cat !== target && cat.age >= 6)?.id
        };
    }

    function startPatrolIncident(actor, target, pending, firsthandPlayer) {
        const state = game.state();
        if (target.rank === "Leader" && target.leaderLives > 1) {
            const loss = game.recordDeath(target, `${target.name} collapsed after a confrontation on a Pinewood patrol.`);
            game.rememberEvent(actor, "patrol_conflict_attempt", {
                description: `${actor.name} remembers the confrontation that cost ${target.name} a life.`,
                participants: [target.id], importance: 5, privateOwnerId: actor.id
            });
            return loss.message;
        }
        const mourners = game.cats().filter(cat => cat !== actor && cat !== target &&
            (closeLossTie(cat, target) || game.relationship(cat, target) >= 65));
        const incident = {
            kind: "patrol_conflict", id: `patrol-conflict:${target.id}`, day: state.day,
            healerId: actor.id, healerName: actor.name, patientId: target.id, patientName: target.name,
            motive: pending.motive, concerns: {}, accounts: {},
            patrolIds: pending.patrolIds ?? [actor.id, target.id, pending.witnessId].filter(Boolean),
            mourners: mourners.map(cat => cat.id)
        };
        (state.deathberryIncidents ??= {})[incident.id] = incident;
        const truth = `${actor.name} knows ${target.name}'s death was deliberate.`;
        privateMemory(actor, "patrol_conflict_truth", incident, [truth, pending.npcReason].filter(Boolean).join(" "), 5);
        const otherWitness = [pending.witnessId, ...(pending.patrolIds ?? [])]
            .map(id => game.getCat(id)).find(cat => cat && cat !== actor && cat !== target &&
                cat.age >= 6 && !cat.quarantined && cat.id !== state.playerCatId);
        const witness = firsthandPlayer ?? otherWitness;
        if (witness && !witness.quarantined) {
            const direct = witness === firsthandPlayer || game.chance(.35);
            observe(incident, witness, direct
                ? `${witness.name} witnessed what happened to ${target.name} and knows ${actor.name} was responsible.`
                : `${witness.name} saw ${actor.name} and ${target.name} arguing shortly before ${target.name} died.`, 2, direct);
        }
        const loss = game.recordDeath(target, `${target.name} went missing after a Pinewood patrol.`);
        if (!loss.revived) game.afterDeath(target);
        return `${actor.name} knows what happened to ${target.name}.`;
    }

    function chooseNpcPatrolOutcome(actor, target, pending) {
        const { day } = game.state();
        const grievances = Relationships.grudgeWith(actor, target).grievances.filter(entry => isRecentPublicGrievance(entry, day));
        const motive = [actor.personality, actor.secondaryPersonality].map(trait => patrolGrievanceMotives[trait])
            .find(entry => entry && grievances.some(grievance => entry.causes.includes(grievance.cause)));
        const fresh = grievances.some(entry => day - entry.day <= 10);
        const recentAmends = actor.memories?.some(memory => day - memory.day >= 0 && day - memory.day <= 15 &&
            memory.participants?.includes(target.id) &&
            (memory.event === "clan_reconciliation" || (memory.event === "made_amends" && memory.accepted)));
        const apprentice = game.cats().find(cat => cat.rank === "Apprentice" &&
            ((cat.mentorId === actor.id && cat.nurseryMentorship?.originalMentorId === target.id) ||
             (cat.mentorId === target.id && cat.nurseryMentorship?.originalMentorId === actor.id)));
        const friend = (pending.patrolIds ?? [pending.witnessId]).map(id => id && game.getCat(id))
            .find(cat => cat && cat !== actor && cat !== target && game.relationship(actor, cat) >= 65);
        const fights = Relationships.fightsStartedAgainst(actor, target);
        const base = patrolFatalChanceByFights[Math.min(fights, patrolFatalChanceByFights.length - 1)];
        const odds = base + (motive ? .06 : 0) + (fresh ? .04 : 0) -
            (recentAmends ? .10 : 0) - (apprentice ? .07 : 0) - (friend ? .05 : 0);
        const grievanceReason = motive?.reason || (fresh ? "The latest grievance was still fresh." : "");
        const fightReason = fights ? `The fights with ${target.name} had made it harder to let go.` : "";
        const fatalChance = game.clamp(odds, patrolFatalChanceMin, patrolFatalChanceMax);
        if (game.chance(Math.min(patrolFatalChanceMax, fatalChance * ClanDiscipline.aggression(actor, day)))) {
            pending.npcReason = grievanceReason || fightReason;
            return "act";
        }

        const hesitation = recentAmends ? "Their recent effort to make amends still mattered." :
            apprentice ? `The thought of what this would do to ${apprentice.name} gave ${actor.name} pause.` :
            friend ? `${actor.name} thought about what this would mean for ${friend.name}.` : "";
        pending.npcReason = hesitation || grievanceReason || fightReason;
        if (!game.chance(.35)) return "leave";
        return hesitation && patrolLeadership(actor.id, target.id) ? "seek_mediation" : "confront";
    }

    function resolveNonfatalPatrolConflict(actor, target, choice) {
        const leader = choice === "seek_mediation" && patrolLeadership(actor.id, target.id);
        const description = leader
            ? `${actor.name} asked ${leader.name} to hear both sides of the dispute with ${target.name}. They agreed to give each other space.`
            : `${actor.name} confronted ${target.name} about the grudge. They argued, then returned to camp unharmed.`;
        const bondChange = leader ? 3 : -3;
        Relationships.setRelationship(actor, target, game.relationship(actor, target) + bondChange,
            game.relationship(target, actor) + bondChange);
        game.log("story", description);
        game.rememberEvent(target, "patrol_grudge_confrontation", { description, importance: 3, participants: [actor.id] });
        return description;
    }

    function showPatrolConflict() {
        const state = game.state();
        const pending = state.pendingPatrolConflict;
        if (!pending) return false;
        const actor = game.getCat(pending.actorId);
        const target = game.getCat(pending.targetId);
        if (!canTakePart(actor, state.playerCatId) || !canTakePart(target, state.playerCatId) || target.id === state.playerCatId ||
            ClanDiscipline.separated(state, actor, target) || !hasSevereConflict(actor, target)) {
            delete state.pendingPatrolConflict;
            game.save();
            return false;
        }
        function resolve(choice, witness) {
            if (state.pendingPatrolConflict !== pending) return;
            delete state.pendingPatrolConflict;
            state.nextPatrolConflictDay = state.day + conflictCooldown;
            if (choice === "act" && !ClanDiscipline.separated(state, actor, target)) {
                return startPatrolIncident(actor, target, pending, witness);
            }
            const confronted = choice === "confront" || choice === "seek_mediation";
            const description = confronted ? resolveNonfatalPatrolConflict(actor, target, choice) : choice === "help"
                ? `${actor.name} returned to camp to seek help before doing something irreversible.`
                : `${actor.name} walked away from an old grudge before anyone was hurt.`;
            game.rememberEvent(actor, confronted ? "patrol_grudge_confrontation" : "walked_away_from_grudge", {
                description: [description, pending.npcReason].filter(Boolean).join(" "), importance: 3,
                privateOwnerId: actor.id, participants: [target.id]
            });
            return description;
        }
        if (actor.id === state.playerCatId) {
            game.scene("An Old Grudge", `After the Pinewood patrol, ${actor.name} has a chance to act on a long-held grudge against ${target.name}.`, actor, [
                { id: "leave", text: "Walk away" },
                { id: "help", text: "Return to camp and seek help" },
                { id: "act", text: "Act on the grudge (fatal)" }
            ], resolve);
            return true;
        }
        const choice = pending.npcChoice ??= chooseNpcPatrolOutcome(actor, target, pending);
        const observer = game.getCat(state.playerCatId);
        if (observer && !observer.quarantined && observer !== actor && observer !== target &&
            (pending.patrolIds ?? [pending.witnessId]).includes(observer.id) &&
            ((pending.lookOpportunity ??= {})[observer.id] ??= game.chance(.80))) {
            game.scene("Two Cats Are Missing",
                `${observer.name} realizes ${actor.name} and ${target.name} are missing from the patrol.`, observer, [
                { id: "look", text: "Go looking for them" },
                { id: "camp", text: "Return to camp with the patrol" }
            ], action => {
                const followed = action === "look";
                const outcome = resolve(choice, followed && choice === "act" ? observer : null);
                const incident = followed && choice === "act" &&
                    incidents().find(entry => entry.id === `patrol-conflict:${target.id}`);
                if (incident) {
                    incident.noticedBy ??= {};
                    incident.noticedBy[observer.id] = true;
                    game.scene("An Old Grudge", `${observer.name} stumbles onto the confrontation and sees that ${actor.name} is responsible for ${target.name}'s death.`,
                        observer, [{ id: "return", text: "Return to camp with what you saw" }], () => { });
                } else if (followed) {
                    return choice === "leave"
                        ? `${observer.name} found the two cats as they were parting. Both returned safely.` : outcome;
                }
            });
            // Keep the NPC's decision stable if the witness reloads before choosing.
            game.save();
            return true;
        }
        resolve(choice);
        game.save();
        return false;
    }

    function start(healer, patient, motive) {
        if (!eligible(healer, patient) || (motive === "mercy" && !severeDiagnosed(patient))) return;

        const state = game.state();
        const mourners = game.cats().filter(cat => cat !== patient && cat !== healer && (
            closeLossTie(cat, patient) || game.relationship(cat, patient) >= 65 ||
            cat.mentorId === patient.id || patient.mentorId === cat.id
        )).sort((a, b) => game.relationship(b, patient) - game.relationship(a, patient));
        const incident = {
            id: `deathberry:${patient.id}`, day: state.day, healerId: healer.id, healerName: healer.name,
            patientId: patient.id, patientName: patient.name, motive,
            requestedRelief: !!patient.careWishes?.[healer.id]?.wantsRelief,
            reviewUntil: state.day + reviewDays, concerns: {}, accounts: {}, aftermath: {},
            mourners: mourners.map(cat => cat.id),
            mournerTies: Object.fromEntries(mourners.map(cat => [cat.id, closeLossTie(cat, patient)]))
        };
        healer.deathberryCache--;
        CatConditions.spendCareAction(healer, state.day);
        const reason = { mercy: `to end ${CatPronouns.get(patient).possessive} suffering`, grudge: "to settle a grudge", silent: "without telling anyone why" };
        privateMemory(healer, "gave_a_deathberry", incident,
            `${healer.name} gave ${patient.name} a deathberry ${reason[motive]}.`, 5);
        if (patient.rank === "Leader" && patient.leaderLives > 1) {
            return game.recordDeath(patient, `${patient.name} collapsed in the medicine cat's den.`).message;
        }
        (state.deathberryIncidents ??= {})[incident.id] = incident;

        const apprentice = game.apprentice(healer);
        const available = game.cats().filter(cat => cat !== healer && cat !== patient && cat.rank !== "Kit" &&
            !cat.quarantined && cat.health >= 35);
        const witness = available.includes(apprentice) && game.chance(.45) ? apprentice :
            game.chance(.28) ? game.pick(available) : null;
        if (witness) {
            const direct = trained(witness);
            observe(incident, witness, direct
                ? `${witness.name} recognized what ${healer.name} gave ${patient.name} as a deathberry.`
                : `${witness.name} saw ${healer.name} give ${patient.name} something unusual before the patient died.`, 2, direct);
        }
        if (!severeDiagnosed(patient)) {
            for (const id of incident.mourners.slice(0, 2)) {
                const mourner = game.getCat(id);
                if (mourner && mourner !== witness) observe(incident, mourner,
                    `${patient.name}'s death came sooner than ${mourner.name} expected.`, 1);
            }
        }

        const loss = game.recordDeath(patient, `${patient.name} died while in the medicine cat's den.`);
        if (!loss.revived) game.afterDeath(patient);
        return `${healer.name} remembers giving ${patient.name} a deathberry.`;
    }

    function openChoice(healer, patient) {
        if (!eligible(healer, patient)) return;
        const choices = [
            { id: "cancel", text: "Leave the berry in the cache" },
            { id: "silent", text: "Feed it and keep your reason private" },
            { id: "grudge", text: "Feed it to settle a grudge" }
        ];
        if (severeDiagnosed(patient)) choices.push({ id: "mercy", text: `Feed it to end ${CatPronouns.get(patient).possessive} suffering` });
        game.scene("A Choice in the Medicine Cat's Den",
            `${patient.name} will die if ${healer.name} gives ${CatPronouns.get(patient).object} the deathberry.`, healer, choices,
            choice => {
                if (choice !== "cancel") return start(healer, patient, choice);
            });
    }

    function suspicion(cat, healer) {
        return incidents().filter(incident =>
            !patrolConflict(incident) && incident.healerId === healer.id && incident.publicDay == null && !incident.dormant
        ).reduce((highest, incident) => Math.max(highest, incident.concerns[cat.id]?.suspicion ?? 0), 0);
    }

    function patrolSuspicion(cat, other) {
        if (other.rank === "Prisoner") return 5;
        return incidents().filter(incident => patrolConflict(incident) &&
            incident.healerId === other.id && incident.publicDay == null)
            .reduce((highest, incident) => Math.max(highest, incident.concerns[cat.id]?.suspicion ?? 0), 0);
    }

    function share(speaker, listener) {
        for (const incident of incidents()) {
            if (incident.publicDay != null || speaker.id === incident.healerId || listener.id === incident.healerId) continue;
            const state = game.state();
            if (patrolConflict(incident) && state.day < incident.day + investigationWindow &&
                speaker.id !== state.playerCatId && listener.id !== state.playerCatId) continue;
            const entry = incident.concerns[speaker.id];
            if (!entry?.suspicion) continue;
            const probability = { curious: .6, observant: .48, loyal: .19, wary: .24 }[speaker.personality] ?? .32;

            // Testimony from a living source can revive a case that went quiet.
            const sourceId = Object.keys(entry.heard).find(id => {
                const account = incident.accounts[id];
                return account && (incident.dormant ? account.direct && id === speaker.id : true) &&
                    (incident.concerns[listener.id]?.heard[id] ?? 0) < account.weight;
            });
            if (!sourceId || !game.chance(probability)) continue;

            const gossip = Gossip.createGossip(patrolConflict(incident) ? "patrol_death_report" : "deathberry_report",
                incident.healerId, incident.patientId,
                { incidentId: incident.id, sourceId });
            // A source who later learns more can update their account in the same conversation channel.
            if (!Gossip.recordGossip(listener, gossip) && !Gossip.knowsGossip(listener, gossip)) continue;
            if (!hear(incident, listener, sourceId)) continue;
            const account = incident.accounts[sourceId];
            if (!patrolConflict(incident) && listener.rank === "Leader" && speaker.id === sourceId && account.direct) {
                incident.proven = true;
                incident.proofReported = true;
            }
            privateMemory(listener, patrolConflict(incident) ? "heard_patrol_death_account" : "heard_medicine_den_account",
                incident, account.observation, 3);
            return account.observation;
        }
        return false;
    }

    function pendingConfession(healer) {
        return incidents().some(incident => !patrolConflict(incident) && incident.healerId === healer.id &&
            incident.publicDay == null && !incident.confession);
    }

    function confession(healer) {
        const incident = incidents().find(entry => !patrolConflict(entry) && entry.healerId === healer.id &&
            entry.publicDay == null && !entry.confession);
        if (!incident) return;
        game.scene("Speak to the Clan Leader", `Will ${healer.name} tell the Clan the truth of how ${incident.patientName} died?`,
            healer, [
            { id: "explain", text: "Admit it and explain why" },
            { id: "admit", text: "Admit it and keep your reason private" },
            { id: "cancel", text: "Wait" }
        ], choice => {
            if (choice !== "cancel") {
                incident.confession = choice;
                incident.proven = true;
                incident.voluntary = !incident.denied && !incident.spokenTo && !incident.earlyQuestionerId &&
                    !incident.proofReported;
                return `${healer.name} asked to speak to the Clan leader.`;
            }
        });
    }

    function askHealer(incident, investigator, healer, { fromPlayerChoice = false, firsthand = false } = {}) {
        if (firsthand) incident.earlyQuestionerId = investigator.id;
        else incident.spokenTo = investigator.id;
        const resolve = choice => {
            if (choice === "deny") {
                incident.denied = true;
                const denial = `${healer.name} denied having a role in ${incident.patientName}'s death.`;
                privateMemory(investigator, "medicine_den_denial", incident,
                    denial, 3);
                if (fromPlayerChoice) {
                    game.scene("Do You Believe the Healer?", denial, investigator, [
                        { id: "defend", text: "Stand by the healer" },
                        { id: "doubt", text: "Keep your doubts" }
                    ], response => {
                        if (response === "defend") incident.defenderId = investigator.id;
                    });
                    return;
                }
                if (game.relationship(investigator, healer) >= 40) incident.defenderId = investigator.id;
                return denial;
            }
            observe(incident, investigator,
                `${healer.name} privately admitted giving ${incident.patientName} a deathberry.`, 3, true);
            if (choice === "explain") {
                incident.privateExplanationTo = investigator.id;
                privateMemory(investigator, "heard_the_healers_reason", incident,
                    `${healer.name} shared ${CatPronouns.get(healer).possessive} reason for acting. ${reasonText(incident, healer)}`);
            }
            return `${healer.name} told ${investigator.name} what happened in private.`;
        };
        if (game.state().playerCatId === healer.id) {
            game.scene("Questions at the Medicine Cat's Den",
                firsthand
                    ? `${investigator.name} asks ${healer.name} what ${CatPronouns.get(healer).subject} gave ${incident.patientName} shortly before the patient died.`
                    : `${investigator.name} asks ${healer.name} what happened to ${incident.patientName}.`, healer,
                [
                    { id: "explain", text: "Admit it and explain why" },
                    { id: "admit", text: "Admit what happened" },
                    { id: "deny", text: "Deny it" }
                ], resolve);
            return true;
        }
        const outcome = resolve(["gentle", "loyal", "helpful"].includes(healer.personality) ? "explain" : "deny");
        return fromPlayerChoice ? outcome : false;
    }

    function followUp(incident, witness, healer) {
        const entry = concern(incident, witness);
        const source = Object.keys(incident.accounts).map(id => game.getCat(id)).find(cat =>
            cat && cat !== witness && !cat.quarantined && !entry.heard[cat.id]);

        function resolve(choice, fromPlayerChoice = false) {
            entry.privateFollowUpUsed = true;
            if (choice === "ask") return askHealer(incident, witness, healer, { fromPlayerChoice, firsthand: true });
            if (choice === "compare") {
                const { observation } = incident.accounts[source.id];
                hear(incident, witness, source.id);
                const description = `${witness.name} compared what ${CatPronouns.get(witness).subject} saw with ${source.name}'s account. ${observation}`;
                privateMemory(witness, "compared_medicine_den_accounts", incident, description, 3);
                return description;
            }
        }

        if (game.state().playerCatId === witness.id) {
            const choices = [{ id: "ask", text: `Ask ${healer.name} what ${CatPronouns.get(healer).subject} gave ${incident.patientName}` }];
            if (source) choices.push({ id: "compare", text: `Compare accounts privately with ${source.name}` });
            choices.push({ id: "leave", text: "Let it go" });
            game.scene("Something in the Medicine Cat's Den",
                incident.accounts[witness.id].observation, witness, choices, choice => resolve(choice, true));
            return true;
        }
        if (source) {
            resolve("compare");
            return false;
        }
        return resolve("ask");
    }

    function question(incident, investigator, healer, leader) {
        const entry = concern(incident, investigator);
        if (game.state().playerCatId === investigator.id && investigator !== leader) {
            game.scene("Questions About the Medicine Cat's Den",
                `${investigator.name} has heard troubling accounts of ${incident.patientName}'s death.`, investigator,
                [
                    { id: "ask", text: `Ask ${healer.name} privately` },
                    { id: "report", text: "Ask clan leadership to look into it" },
                    { id: "accuse", text: "Publicly name the healer as a suspect" },
                    { id: "exaggerate", text: `Claim a witness saw ${healer.name} collecting deathberries` },
                    { id: "wait", text: "Wait for more evidence" }
                ], choice => {
                    entry.questioned = true;
                    if (choice === "ask") return askHealer(incident, investigator, healer, { fromPlayerChoice: true });
                    if (choice === "report") incident.referredBy = investigator.id;
                    if (choice === "accuse" || choice === "exaggerate") correctAccusation(incident, investigator, healer, choice);
                });
            return true;
        }

        entry.questioned = true;
        if (investigator !== leader && investigator.mentorId !== healer.id &&
            ["observant", "wary", "bold"].includes(investigator.personality)) {
            incident.referredBy = investigator.id;
            return false;
        }
        return askHealer(incident, investigator, healer);
    }

    function correctAccusation(incident, investigator, healer, choice) {
        const exaggerated = choice === "exaggerate";
        const description = exaggerated
            ? `${investigator.name} claimed a witness saw ${healer.name} collecting deathberries. The accounts ${CatPronouns.get(investigator).subject} presented did not support that claim.`
            : `${investigator.name} publicly blamed ${healer.name} for ${incident.patientName}'s death before the Clan had solid proof. The accusation was set aside.`;
        game.log("story", description);
        game.grievance(healer, investigator, "unfair_medicine_den_accusation", incident.id, game.state().day);
        if (exaggerated) adjust(investigator, "respect", -6);
    }

    function reasonText(incident, healer) {
        const pronouns = CatPronouns.get(healer);
        if (incident.motive === "mercy") {
            return `${incident.healerName} said ${pronouns.subject} wanted to end the patient's suffering.` +
                (incident.requestedRelief ? " The patient had asked for the pain to end." : "");
        }
        if (incident.motive === "grudge") return `${incident.healerName} admitted acting out of a grudge.`;
        return `${incident.healerName} said ${pronouns.subject} had kept ${pronouns.possessive} reasons to ${pronouns.reflexive}.`;
    }

    function denialBondLoss(tie, mourner, apprentice, witness) {
        if (tie === "family") return 125;
        if (tie === "bestFriend") return 100;
        if (mourner) return 80;
        if (apprentice) return 65;
        return witness ? 55 : 0;
    }

    function reveal(incident, leader, choice) {
        if (incident.publicDay != null) return;
        const state = game.state();
        incident.publicDay = state.day;
        const healer = game.getCat(incident.healerId);
        const patient = state.starClan.find(cat => cat.id === incident.patientId);
        const explained = (incident.confession ?? choice) === "explain";
        const mercy = explained && incident.motive === "mercy";
        const grudge = explained && incident.motive === "grudge";
        const deniedAtHearing = choice === "deny";
        const description = `The clan learned that ${incident.healerName} gave ${incident.patientName} a deathberry.` +
            (deniedAtHearing ? ` ${incident.healerName} denied it even after the Clan heard firsthand evidence.` :
                explained ? ` ${reasonText(incident, healer)}` : "");
        if (patient) patient.deathCause = `${patient.name} died after ${incident.healerName} gave ${CatPronouns.get(patient).object} a deathberry.`;
        game.log("story", description);

        const apprentice = healer && game.apprentice(healer);
        const witnesses = new Set(Object.entries(incident.accounts ?? {}).filter(([, account]) => account.direct).map(([id]) => id));
        const affected = new Set([
            ...(deniedAtHearing ? [incident.mourners[0], ...witnesses, apprentice?.id] : []),
            ...incident.mourners, apprentice?.id, incident.defenderId
        ]);
        const reactions = [];
        for (const id of affected) {
            const cat = game.getCat(id);
            if (!cat || id === incident.healerId) continue;
            const mourner = incident.mourners.includes(id);
            const betrayed = incident.denied && id === incident.defenderId;
            const tie = mourner && (incident.mournerTies
                ? incident.mournerTies[id] : closeLossTie(cat, patient));
            const denialLoss = deniedAtHearing
                ? denialBondLoss(tie, mourner, id === apprentice?.id, witnesses.has(id))
                : 0;
            const severity = grudge ? 20 : mercy ? 8 : 14;
            const closeness = healer && game.relationship(cat, healer) >= 60 ? 4 : 0;
            const empathy = mercy && ["gentle", "patient", "helpful"].includes(cat.personality)
                ? (incident.requestedRelief ? 6 : 4) : 0;
            if (healer) {
                const ordinaryLoss = severity + (mourner ? 4 : -4) + closeness - empathy;
                const loss = (denialLoss || ordinaryLoss) + (betrayed ? 5 : 0);
                game.setRelationship(cat, healer, game.relationship(cat, healer) - loss);
                if (healer.rank === "Leader") Leadership.adjustRespect(cat, healer, -loss);
                if (denialLoss || betrayed || (!mercy && mourner)) game.grievance(cat, healer, "betrayal_of_care",
                    incident.id, state.day, { strength: denialLoss || grudge || betrayed ? 2 : 1 });
            }
            const betrayal = betrayed && healer
                ? `${cat.name} had believed ${healer.name}'s denial. Learning the truth shattered ${CatPronouns.get(cat).possessive} trust in ${healer.name}.`
                : "";
            if (betrayal) {
                Relationships.adjustTrust(cat, healer, -45);
                privateMemory(cat, "trust_shaken", incident, betrayal, 5);
            }
            let reaction = "";
            if (denialLoss) {
                if (mourner) reaction = `${cat.name} said ${incident.patientName} deserved the truth, then walked away.`;
                else if (id === apprentice?.id) reaction = `${cat.name} stepped away from ${CatPronouns.get(cat).possessive} mentor and asked to leave the hearing.`;
                else reaction = `${cat.name} spoke up. “We heard what happened. How can you still deny it?”`;
                reactions.push(reaction);
            }
            game.rememberEvent(cat, "medicine_den_revelation", {
                description: reaction ? `${description} ${reaction}` : description,
                importance: 5, participants: [incident.patientId, incident.healerId], incidentId: incident.id
            });
        }

        const publicReactions = reactions.slice(0, 2).join(" ");
        if (publicReactions) game.log("story", publicReactions);
        const outcome = publicReactions ? `${description} ${publicReactions}` : description;
        if (!healer) return outcome;
        const respectLoss = (mercy ? 8 : grudge ? 20 : 14) - (incident.voluntary ? 5 : 0);
        adjust(healer, "respect", -respectLoss - (incident.denied ? 5 : 0));
        game.rememberEvent(healer, "medicine_den_hearing", {
            description: outcome, importance: 5, participants: [incident.patientId, leader?.id].filter(Boolean),
            incidentId: incident.id
        });
        return outcome;
    }

    function hearing(incident) {
        incident.proven = true;
        incident.proofReported = true;
        const healer = game.getCat(incident.healerId);
        const leader = patrolLeadership(incident.healerId);
        if (healer && healer.id === game.state().playerCatId && !incident.confession && !incident.hearingStatement) {
            game.scene("The Medicine Cat's Den Hearing",
                `Clan leadership has heard firsthand evidence about ${incident.patientName}'s death.`, healer,
                [
                    { id: "explain", text: "Admit it and explain why" },
                    { id: "admit", text: "Admit what happened" },
                    { id: "deny", text: "Maintain your denial" }
                ], choice => {
                    if (choice === "deny") incident.denied = true;
                    incident.hearingStatement = choice;
                });
            return true;
        }
        const statement = incident.hearingStatement ??
            (healer && ["gentle", "loyal", "helpful"].includes(healer.personality) ? "explain" : "publish");
        if (!healer) {
            reveal(incident, leader, statement);
            game.save();
            return false;
        }
        const explanation = (incident.confession ?? statement) === "explain" ? ` ${reasonText(incident, healer)}` : "";
        const description = `The Clan hears that ${healer.name} gave ${incident.patientName} a deathberry.${explanation}`;
        return publishFindings(incident, healer, "The Medicine Cat's Den Hearing", description,
            () => reveal(incident, leader, statement));
    }

    function oversight(healer) {
        return incidents().find(incident => incident.healerId === healer.id && incident.supervisionUntil > game.state().day);
    }

    function supervisor(healer, patient) {
        const available = game.cats().filter(cat => cat !== healer && cat !== patient && !cat.quarantined && cat.health >= 35);
        return available.find(cat => cat.rank === "Medicine Cat") ??
            available.find(cat => cat.id === game.apprentice(healer)?.id && trained(cat)) ??
            available.find(cat => cat.rank === "Leader" || cat.rank === "Deputy");
    }

    function noteCare(healer, patient) {
        const incident = oversight(healer);
        if (!incident) return "";
        incident.careDays ??= [];
        if (!incident.careDays.includes(game.state().day)) incident.careDays.push(game.state().day);
        const reviewer = supervisor(healer, patient);
        return reviewer ? `${reviewer.name} checked the treatment.` : "The treatment was recorded for review.";
    }

    function apprenticeReview(incident) {
        const apprentice = game.getCat(incident.apprenticeReviewId);
        const healer = game.getCat(incident.healerId);
        if (!apprentice || !healer || apprentice.rank !== "Apprentice" || apprentice.mentorId !== healer.id) {
            incident.apprenticeReviewed = true;
            return false;
        }
        const alternative = !apprentice.quarantined && game.cats().find(cat =>
            cat !== healer && game.canTakeApprentice(cat));
        function resolve(choice) {
            incident.apprenticeReviewed = true;
            if (choice === "transfer" && alternative && game.canTakeApprentice(alternative)) {
                return game.transferApprentice(alternative, apprentice);
            }
            const description = `${apprentice.name} chose to stay with ${healer.name} and help review ${CatPronouns.get(healer).possessive} work.`;
            game.log("training", description);
            return description;
        }
        if (game.state().playerCatId === apprentice.id) {
            const choices = [{ id: "stay", text: `Stay and help review ${CatPronouns.get(healer).possessive} work` }];
            if (alternative) choices.push({ id: "transfer", text: `Train with ${alternative.name}` });
            game.scene("An Apprentice's Decision", `${apprentice.name} must decide how to continue ${CatPronouns.get(apprentice).possessive} training.`,
                apprentice, choices, resolve);
            return true;
        }
        resolve(alternative && game.relationship(apprentice, healer) < 35 && apprentice.personality !== "loyal"
            ? "transfer" : "stay");
        return false;
    }

    function finishReview(incident) {
        incident.reviewCompleted = true;
        const healer = game.getCat(incident.healerId);
        if (!healer || (incident.careDays?.length ?? 0) < 2) return;
        adjust(healer, "respect", 4);
        const cat = game.getCat(incident.defenderId ?? incident.apprenticeReviewId) ?? game.getCat(incident.mourners[0]);
        if (cat) {
            game.setRelationship(cat, healer, game.relationship(cat, healer) + 5);
            game.resolveGrievance(cat, healer, incident.id);
        }
        game.log("story", `The clan finished reviewing ${healer.name}'s care. Though the Clan will never forget what ${CatPronouns.get(healer).subject} did, camp still relies on ${healer.name}'s expertise. After some debate, the Clan agreed to let ${CatPronouns.get(healer).object} return to normal duties.`);
    }

    function isVictimOf(healerId, patientId) {
        return incidents().some(incident => incident.patientId === patientId && incident.healerId === healerId);
    }

    function showNightmare() {
        const state = game.state();
        for (const incident of incidents()) {
            if (incident.nightmareDay != null || state.day <= incident.day) continue;
            const healer = game.getCat(incident.healerId);
            if (!healer) continue;

            if (patrolConflict(incident)) {
                const vision = `${healer.name} dreamed that ${incident.patientName} was waiting at the edge of Pinewood.`;
                const wake = () => {
                    if (incident.nightmareDay != null) return;
                    incident.nightmareDay = state.day;
                    privateMemory(healer, "patrol_conflict_nightmare", incident, vision, 5);
                    return vision;
                };
                if (healer.id === state.playerCatId) {
                    game.scene("A Silent Trail", vision, healer, [{ id: "wake", text: "Wake up" }], wake);
                    return true;
                }
                wake();
                continue;
            }

            const question = incident.motive === "mercy"
                ? "Did you ever care about me, or were you always a foxheart?"
                : "Did you think I wouldn't remember what you gave me?";
            const vision = `${healer.name} dreamed of standing in front of the sickbeds. ${incident.patientName} lay in the nest before ${CatPronouns.get(healer).object}, alive and alert. “${question}”`;
            function wake(choice) {
                if (incident.nightmareDay != null) return;
                incident.nightmareDay = state.day;
                const ending = choice === "answer"
                    ? `${healer.name} tried to answer, but the den went dark before ${CatPronouns.get(healer).subject} could speak. Just before waking, ${healer.name} realized all the stars have disappeared from the night sky outside.`
                    : `${healer.name} flattened ${CatPronouns.get(healer).possessive} ears and turned away from the whispers. The dream ended before ${CatPronouns.get(healer).subject} reached the den's exit.`;
                privateMemory(healer, "deathberry_nightmare", incident, `${vision} ${ending}`, 5);
                return ending;
            }
            if (healer.id === state.playerCatId) {
                game.scene("The Empty Nest", vision, healer, [
                    { id: "answer", text: `Try to answer ${incident.patientName}` },
                    { id: "turn_away", text: "Turn away" }
                ], wake);
                return true;
            }
            wake(["gentle", "loyal", "bold"].includes(healer.personality) ? "answer" : "turn_away");
        }
        return false;
    }

    function aftermath(incident) {
        const cat = game.getCat(game.state().playerCatId);
        if (!cat || !(cat.id === incident.healerId || (incident.publicDay != null && incident.mourners.includes(cat.id))) ||
            incident.aftermath[cat.id]) return false;
        const earliest = cat.id === incident.healerId ? incident.day : incident.publicDay;
        if (game.state().day <= earliest || game.state().day > earliest + reviewDays) return false;
        game.scene("After the Vigil", `${cat.name} sits alone after remembering ${incident.patientName}. What does the silence of StarClan mean to ${CatPronouns.get(cat).object}?`,
            cat, [
            { id: "comfort", text: "Take comfort in StarClan's silence" },
            { id: "doubt", text: "Question why StarClan stayed silent" },
            { id: "quiet", text: `Remember ${incident.patientName} quietly` }
        ], choice => {
            incident.aftermath[cat.id] = true;
            adjust(cat, "faith", choice === "comfort" ? 3 : choice === "doubt" ? -3 : 0);
            const reflection = {
                comfort: `took comfort in the thought that StarClan’s silence meant approval of ${CatPronouns.get(cat).possessive} decision`,
                doubt: "questioned why StarClan had stayed silent",
                quiet: `sat quietly with the memory of ${incident.patientName}`
            };
            const description = `${cat.name} remembered ${incident.patientName} and ${reflection[choice]}.`;
            privateMemory(cat, "medicine_den_reflection", incident, description);
            return description;
        });
        return true;
    }

    function pendingPatrolConfession(actor) {
        return incidents().find(incident => patrolConflict(incident) && incident.healerId === actor.id &&
            incident.publicDay == null && !incident.proven);
    }

    function confessPatrolIncident(actor) {
        const incident = pendingPatrolConfession(actor);
        if (!incident || actor.id !== game.state().playerCatId) return;
        game.scene("Tell the Clan Leader", `Will ${actor.name} admit responsibility for ${incident.patientName}'s death?`, actor, [
            { id: "admit", text: "Admit what happened" },
            { id: "wait", text: "Wait" }
        ], choice => {
            if (choice !== "admit") return;
            incident.proven = true;
            incident.confession = "admit";
            incident.referredBy = actor.id;
            return "You asked Clan leadership to hear your account.";
        });
    }

    function openPatrolCases(cat) {
        if (!cat?.alive || cat.age < 6 || cat.quarantined) return [];
        return incidents().filter(incident => patrolConflict(incident) && incident.publicDay == null &&
            !incident.hearingReady && incident.healerId !== cat.id && game.getCat(incident.healerId) &&
            (!incident.dormant || hasPatrolProof(incident, cat)));
    }

    function patrolLeadership(suspectId, otherId) {
        const available = game.cats().filter(cat => cat.id !== suspectId && cat.id !== otherId && !cat.quarantined);
        return available.find(cat => cat.rank === "Leader") ?? available.find(cat => cat.rank === "Deputy");
    }

    function patrolContacts(incident, investigator) {
        return [...new Set(incident.patrolIds ?? [incident.healerId, ...Object.keys(incident.accounts)])]
            .map(id => game.getCat(id)).filter(cat => cat && cat !== investigator && !cat.quarantined);
    }

    function hasPatrolProof(incident, cat) {
        const heard = incident.concerns[cat.id]?.heard ?? {};
        return Object.keys(heard).some(id => incident.accounts[id]?.direct &&
            (id === cat.id || game.getCat(id)));
    }

    function adjustSuspicion(incident, cat, amount) {
        const entry = concern(incident, cat);
        entry.suspicion = game.clamp(entry.suspicion + amount, 0, 5);
    }

    function reportPatrolCase(incident, investigator, leader) {
        if (!leader || incident.publicDay != null || incident.hearingReady) return;
        const entry = concern(incident, investigator);
        const evidence = hasPatrolProof(incident, investigator);
        if ((!evidence && entry.suspicion < 3) || entry.reportAgainDay > game.state().day) return;
        if (leader !== investigator && Relationships.trustToward(leader, investigator) < 30) {
            entry.reportAgainDay = game.state().day + 10;
            const description = `${leader.name} brushed off ${investigator.name}'s report and asked for stronger support.`;
            privateMemory(investigator, "patrol_report_brushed_off", incident, description, 3);
            return description;
        }
        for (const id of Object.keys(entry.heard)) if (leader !== investigator && incident.accounts[id]) hear(incident, leader, id);
        incident.referredBy = investigator.id;
        incident.proven = evidence;
        incident.hearingReady = true;
        return `${leader.name} agreed to call a Clan meeting.`;
    }

    function answerPatrolQuestion(incident, investigator, interviewee, tone, admitted = false) {
        const entry = concern(incident, investigator);
        (entry.interviewed ??= {})[interviewee.id] = game.state().day;
        const isSuspect = interviewee.id === incident.healerId;
        const proved = hasPatrolProof(incident, investigator);
        let reply;
        if (isSuspect) {
            const trust = Relationships.trustToward(interviewee, investigator);
            const bond = game.relationship(interviewee, investigator);
            const guarded = tone === "press" ? .18 : tone === "support" ? -.10 : 0;
            const odds = game.clamp(.05 + (trust - 50) * .009 + bond * .002 + entry.suspicion * .025 - guarded, .02, .90);
            if (admitted || (interviewee.id !== game.state().playerCatId && game.chance(odds))) {
                reply = `${interviewee.name} admitted responsibility to ${investigator.name} in private.`;
                observe(incident, investigator, reply, 5, true);
            } else {
                reply = `${interviewee.name} denied responsibility.`;
                const credulity = Relationships.trustToward(investigator, interviewee) +
                    game.relationship(investigator, interviewee) * .15 - entry.suspicion * 7;
                if (!proved && game.chance(game.clamp(credulity / 100, .05, .95))) {
                    adjustSuspicion(incident, investigator, -2);
                    reply += ` ${investigator.name} believed the denial.`;
                } else if (!proved && tone === "press") {
                    adjustSuspicion(incident, investigator, 1);
                    reply += ` ${investigator.name} remained suspicious.`;
                }
            }
        } else {
            const sourceId = Object.keys(incident.concerns[interviewee.id]?.heard ?? {}).find(id =>
                incident.accounts[id] && !entry.heard[id]);
            if (sourceId && (tone !== "press" || Relationships.trustToward(interviewee, investigator) >= 40)) {
                hear(incident, investigator, sourceId);
                reply = incident.accounts[sourceId].observation;
            } else {
                if (tone === "press" && !proved) adjustSuspicion(incident, investigator, -1);
                reply = `${interviewee.name} had nothing further to share.`;
            }
        }
        privateMemory(investigator, "patrol_investigation", incident, reply, 3);
        return reply;
    }

    function askPatrolContact(incident, investigator, interviewee) {
        game.scene("Ask About the Patrol", `How will ${investigator.name} speak with ${interviewee.name}?`, investigator, [
            { id: "ask", text: "Ask what they remember" },
            { id: "support", text: "Give them the opportunity to tell their side" },
            { id: "press", text: "Press them for an answer" },
            { id: "leave", text: "Leave it for now" }
        ], tone => {
            if (tone !== "leave") return answerPatrolQuestion(incident, investigator, interviewee, tone);
        });
    }

    function openPatrolInvestigation(investigator, incidentId) {
        const incident = openPatrolCases(investigator).find(entry => entry.id === incidentId);
        if (!incident || investigator.id !== game.state().playerCatId) return;
        const entry = concern(incident, investigator);
        const { day } = game.state();
        const leader = patrolLeadership(incident.healerId);
        const contacts = patrolContacts(incident, investigator).filter(cat => (entry.interviewed?.[cat.id] ?? -5) + 3 <= day);
        const choices = contacts.map(cat => ({ id: cat.id, text: `Ask ${cat.name} about the patrol` }));
        if (leader && (hasPatrolProof(incident, investigator) || entry.suspicion >= 3) && !(entry.reportAgainDay > day)) {
            choices.push({ id: "report", text: leader === investigator ? "Call a Clan meeting" : `Report to ${leader.name}` });
        }
        choices.push({ id: "leave", text: "Leave for now" });
        game.scene("Pinewood Investigation", `${incident.patientName} did not return with the patrol. Your suspicion is ${entry.suspicion}/5.`,
            investigator, choices, choice => {
                (incident.noticedBy ??= {})[investigator.id] = true;
                if (choice === "report") return reportPatrolCase(incident, investigator, leader);
                const contact = contacts.find(cat => cat.id === choice);
                if (contact) askPatrolContact(incident, investigator, contact);
            });
    }

    function exposePatrolIncident(incident, actor) {
        if (incident.publicDay != null || !incident.proven) return;
        const state = game.state();
        incident.publicDay = state.day;
        const victim = state.starClan.find(cat => cat.id === incident.patientId);
        if (victim) victim.deathCause = `${incident.patientName} was killed by ${incident.healerName} after the Pinewood patrol.`;
        const description = `The Clan learned that ${incident.healerName} was responsible for ${incident.patientName}'s death.`;
        game.log("story", description);
        if (actor) adjust(actor, "respect", incident.confession ? -15 : -20);
        for (const cat of game.cats()) {
            if (cat === actor) continue;
            const mourner = incident.mourners.includes(cat.id);
            const witnessed = Boolean(incident.accounts[cat.id]?.direct);
            if (actor) {
                Relationships.adjustTrust(cat, actor, mourner ? -20 : witnessed ? -12 : -5);
                if (actor.rank === "Leader") Leadership.adjustRespect(cat, actor, mourner ? -25 : -12);
                Relationships.setRelationship(cat, actor, game.relationship(cat, actor) - (mourner ? 30 : witnessed ? 15 : 5),
                    game.relationship(actor, cat));
                if (mourner) game.grievance(cat, actor, "patrol_death", incident.id, state.day);
            }
            if (mourner || witnessed) game.rememberEvent(cat, "patrol_death_revealed", {
                description, importance: 4, participants: [incident.patientId, incident.healerId], incidentId: incident.id
            });
        }
        return description;
    }

    function confine(actor, days, { shortTerm = false } = {}) {
        const state = game.state();
        if (shortTerm) {
            actor.prisonShortTerm = true;
        } else {
            for (const cat of game.cats()) {
                if (cat !== actor) Relationships.adjustTrust(cat, actor, -100);
            }
            actor.respect = 0;
            actor.trust = 0;
        }
        actor.prisonFormerRank = actor.rank === "Deputy" ? "Warrior" : actor.rank;
        actor.prisonUntilDay = state.day + days;
        actor.rank = "Prisoner";
        game.reassignDuties(actor);
        const sentence = `${actor.name} will remain a prisoner in camp until Day ${actor.prisonUntilDay}.`;
        game.log("story", sentence);
        return sentence;
    }

    function patrolMeeting(incident, leader, actor) {
        if (!incident.proven) {
            const close = () => {
                delete incident.hearingReady;
                const reporter = game.getCat(incident.referredBy);
                if (reporter) concern(incident, reporter).reportAgainDay = game.state().day + 10;
                const description = `The Clan gathered in the camp clearing to discuss ${incident.patientName}'s disappearance. After hearing everyone out, ${leader.name} did not believe there was enough evidence to pin blame on anyone, so the disappearance of ${incident.patientName} remains unsolved and unpunished.`;
                game.log("story", description);
                return description;
            };
            const player = game.getCat(game.state().playerCatId);
            if (player) {
                game.scene("A Clan Meeting", `The Clan gathers in the camp clearing to discuss ${incident.patientName}'s disappearance. The emerging accounts ${leader.name} has been given raises concern.`,
                    player, [{ id: "hear", text: "Hear the Clan's decision" }], close);
                return true;
            }
            close();
            game.save();
            return false;
        }
        return publishFindings(incident, actor, "The Pinewood Hearing",
            `${leader.name} presents the evidence regarding ${incident.patientName}'s death.`,
            () => exposePatrolIncident(incident, actor));
    }

    function publishFindings(incident, actor, title, description, disclose) {
        const player = game.getCat(game.state().playerCatId);
        const finish = () => {
            const revelation = disclose();
            if (!revelation) return;
            const state = game.state();
            const victim = state.starClan.find(cat => cat.id === incident.patientId) ?? { id: incident.patientId };
            const witnesses = game.cats().filter(cat => incident.accounts[cat.id]?.direct);
            ClanDiscipline.record(state, actor, { kind: "killing", victim, witnesses, evidence: "proven", source: incident.id });
            return revelation;
        };
        if (player) {
            game.scene(title, description, player, [{ id: "hear", text: "Hear the findings" }], finish);
            return true;
        }
        finish();
        game.save();
        return false;
    }

    function advancePrisonSentences() {
        const { day } = game.state();
        for (const cat of game.cats()) {
            if (cat.rank !== "Prisoner") continue;
            if (!cat.prisonShortTerm) {
                cat.respect = 0;
                cat.trust = 0;
            }
            if (day >= cat.prisonUntilDay) {
                delete cat.prisonUntilDay;
                cat.rank = cat.prisonFormerRank ?? (cat.age >= 96 ? "Elder" : "Warrior");
                delete cat.prisonFormerRank;
                delete cat.prisonShortTerm;
                game.log("story", `${cat.name} completed the camp sentence and can leave camp again.`);
            }
        }
    }

    function advancePatrolIncident(incident) {
        const state = game.state();
        if (incident.publicDay != null) return false;
        const age = state.day - incident.day;
        if (!incident.proven && age >= suspicionDecayStart) {
            const periods = 1 + Math.floor((age - suspicionDecayStart) / 30);
            const due = periods - (incident.suspicionDecayPeriods ?? 0);
            if (due > 0) {
                for (const entry of Object.values(incident.concerns)) {
                    entry.suspicion = Math.max(0, entry.suspicion - due);
                }
                incident.suspicionDecayPeriods = periods;
                incident.dormant = !Object.values(incident.concerns).some(entry => entry.suspicion > 0);
            }
        } else if (!incident.proven) {
            incident.dormant = false;
        }
        const actor = game.getCat(incident.healerId);
        if (!actor) {
            incident.dormant = true;
            return false;
        }
        const leader = patrolLeadership(incident.healerId);
        if (leader && (incident.hearingReady || incident.proven)) return patrolMeeting(incident, leader, actor);
        const player = game.getCat(state.playerCatId);
        if (age < investigationWindow && openPatrolCases(player).includes(incident) && !incident.noticedBy?.[player.id]) {
            game.scene("A Cat Hasn't Returned", `${incident.patientName} never returned with the Pinewood patrol.`, player, [
                { id: "ask", text: "Ask the patrolmates what they remember" },
                { id: "later", text: "Look into it later" }
            ], choice => {
                (incident.noticedBy ??= {})[player.id] = true;
                adjustSuspicion(incident, player, 1);
                if (choice === "ask") openPatrolInvestigation(player, incident.id);
            });
            return true;
        }
        if (age >= investigationWindow && leader && incident.lastNpcInvestigationDay !== state.day) {
            const investigator = game.cats().filter(cat => {
                const entry = incident.concerns[cat.id];
                if (cat === player || cat.rank === "Prisoner" || !entry || !openPatrolCases(cat).includes(incident)) return false;
                if (hasPatrolProof(incident, cat) || entry.suspicion >= 3) return !(entry.reportAgainDay > state.day);
                return entry.suspicion >= 2 && (entry.interviewed?.[actor.id] ?? -5) + 7 <= state.day;
            }).sort((a, b) =>
                Number(hasPatrolProof(incident, b)) - Number(hasPatrolProof(incident, a)) ||
                incident.concerns[b.id].suspicion - incident.concerns[a.id].suspicion)[0];
            if (investigator) {
                incident.lastNpcInvestigationDay = state.day;
                const entry = concern(incident, investigator);
                if (hasPatrolProof(incident, investigator) || entry.suspicion >= 3) {
                    reportPatrolCase(incident, investigator, leader);
                } else if ((entry.interviewed?.[actor.id] ?? -5) + 7 <= state.day) {
                    if (actor === player) {
                        game.scene("A Patrolmate Asks Questions", `${investigator.name} asks what happened to ${incident.patientName}.`,
                            player, [{ id: "deny", text: "Deny responsibility" }, { id: "admit", text: "Admit it in private" }],
                            choice => answerPatrolQuestion(incident, investigator, actor, "ask", choice === "admit"));
                        return true;
                    }
                    answerPatrolQuestion(incident, investigator, actor, "ask");
                }
                game.save();
                if (incident.hearingReady) return patrolMeeting(incident, leader, actor);
            }
        }
        return false;
    }

    function advance() {
        const state = game.state();
        const leader = game.cats().find(cat => cat.rank === "Leader") ?? game.cats().find(cat => cat.rank === "Deputy");
        for (const incident of incidents()) {
            if (patrolConflict(incident)) {
                if (advancePatrolIncident(incident)) return true;
                continue;
            }
            if (incident.publicDay != null) {
                if (incident.supervisionUntil != null) {
                    if (!incident.reviewCompleted && state.day >= incident.supervisionUntil) finishReview(incident);
                    if (incident.apprenticeReviewId && !incident.apprenticeReviewed && state.day > incident.publicDay &&
                        apprenticeReview(incident)) return true;
                }
                if (aftermath(incident)) return true;
                continue;
            }
            if (incident.proven) {
                if (hearing(incident)) return true;
                continue;
            }
            if (state.day >= incident.reviewUntil) incident.dormant = true;
            if (incident.dormant || state.day <= incident.day) {
                if (aftermath(incident)) return true;
                continue;
            }
            const healer = game.getCat(incident.healerId);
            const referral = game.getCat(incident.referredBy);
            const leads = Object.entries(incident.accounts);
            const direct = leads.find(([id, account]) => account.direct && game.getCat(id) &&
                (referral || incident.concerns[leader?.id]?.heard[id] || id === leader?.id ||
                    incident.mourners.includes(id) || state.day >= incident.day + 3));
            if (direct) {
                if (hearing(incident)) return true;
                continue;
            }
            if (referral && leader) {
                const report = incident.concerns[referral.id];
                for (const id of Object.keys(report?.heard ?? {})) hear(incident, leader, id);
                delete incident.referredBy;
            }
            if (healer && !incident.spokenTo) {
                const investigator = game.cats().filter(cat => {
                    const entry = incident.concerns[cat.id];
                    return entry?.suspicion >= 3 && !entry.questioned && !cat.quarantined;
                }).sort((a, b) => Number(b.id === state.playerCatId) - Number(a.id === state.playerCatId) ||
                    Number(b.mentorId === healer.id) - Number(a.mentorId === healer.id) ||
                    incident.concerns[b.id].suspicion - incident.concerns[a.id].suspicion)[0];
                if (investigator) {
                    if (question(incident, investigator, healer, leader)) return true;
                } else {
                    const witness = game.cats().find(cat => {
                        const entry = incident.concerns[cat.id];
                        const account = incident.accounts[cat.id];
                        // In existing saves, a weight-two non-direct account is an eyewitness's unusual-treatment observation.
                        return cat.personality === "observant" && !cat.quarantined &&
                            entry?.suspicion === 2 && !entry.privateFollowUpUsed &&
                            account?.weight === 2 && !account.direct;
                    });
                    if (witness && followUp(incident, witness, healer)) return true;
                }
            }
            if (aftermath(incident)) return true;
        }
        return false;
    }

    function requestsDifferentHealer(incident, patient) {
        if (patrolConflict(incident)) return false;
        if (incident.publicDay != null) {
            return incident.supervisionUntil > game.state().day && incident.mourners.includes(patient.id);
        }
        return !incident.dormant && incident.concerns[patient.id]?.suspicion >= 3;
    }

    function prefersOtherHealer(patient, healer) {
        return incidents().some(incident => incident.healerId === healer.id && requestsDifferentHealer(incident, patient));
    }

    function recordHealerRequest(incident, patient) {
        if (patient.id === incident.healerId || !requestsDifferentHealer(incident, patient) ||
            !(patient.quarantined || game.needsIsolation(patient))) return;
        const healer = game.getCat(incident.healerId);
        if (healer?.rank !== "Medicine Cat") return;
        const recorded = incident.patientRequestIds ??= [];
        if (recorded.includes(patient.id)) return;
        recorded.push(patient.id);
        adjust(healer, "respect", -2);
    }

    function recordPatientRequests() {
        const cats = game.cats();
        for (const incident of incidents()) {
            for (const patient of cats) recordHealerRequest(incident, patient);
        }
    }

    return {
        initialize,
        eligible,
        openChoice,
        canAskWishes,
        askWishes,
        share,
        pendingConfession,
        confession,
        advance,
        considerPatrolConflict,
        showPatrolConflict,
        pendingPatrolConfession,
        confessPatrolIncident,
        openPatrolCases,
        openPatrolInvestigation,
        patrolSuspicion,
        advancePrisonSentences,
        confine,
        isVictimOf,
        showNightmare,
        oversight,
        noteCare,
        prefersOtherHealer,
        recordPatientRequests,
        suspicion
    };
})();
