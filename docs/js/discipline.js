window.ClanDiscipline = (() => {
    const probationDays = 30;
    const cleanKitDays = 14;
    const offenses = {
        prank: { label: "disruptive pranks", severity: 1 },
        argument: { label: "public arguments", severity: 1 },
        sneaking: { label: "sneaking out of camp", severity: 2 },
        outsider: { label: "unauthorized contact with an outsider", severity: 2 },
        fight: { label: "starting a physical confrontation", severity: 2 },
        severeHarm: { label: "seriously harming a Clanmate", severity: 3 },
        killing: { label: "killing a Clanmate", severity: 4 }
    };
    const labels = {
        warn: "Issue a warning", admonish: "Publicly admonish", chores: "Assign probationary chores",
        delay: "Delay rank progression", confinement: "Order short confinement", prison: "Order confinement", exile: "Order exile",
        no_punishment: "Close the case without punishment"
    };

    function record(state, cat, { kind, victim, witnesses = [], evidence = "reported", intent = "deliberate", source }) {
        if (!cat?.alive || !offenses[kind]) return;
        const ledger = state.discipline ??= { cases: [] };
        const id = `${source ?? `${kind}:${state.day}:${victim?.id ?? "camp"}`}:${cat.id}`;
        if (ledger.cases.some(entry => entry.id === id)) return;
        const entry = { id, accusedId: cat.id, victimId: victim?.id, kind, day: state.day,
            witnessIds: witnesses.map(witness => witness.id), evidence, intent, onProbation: onProbation(cat, state.day) };
        ledger.cases.push(entry);
        return entry;
    }

    function confirmed(entry) {
        return entry.evidence === "witnessed" || entry.evidence === "proven";
    }

    function onProbation(cat, day) {
        return cat.discipline?.probationUntil > day;
    }

    function priorCases(state, entry) {
        const minor = offenses[entry.kind].severity === 1;
        const cases = state.discipline?.cases ?? [];
        const position = cases.indexOf(entry);
        return cases.slice(0, position === -1 ? cases.length : position).filter(other => other.accusedId === entry.accusedId &&
            other.day <= entry.day && confirmed(other) && other.intent !== "selfDefense" &&
            (minor ? other.kind === entry.kind && entry.day - other.day <= 30 :
                offenses[other.kind].severity >= 2 && entry.day - other.day <= 90));
    }

    function pending(state, getCat) {
        return (state.discipline?.cases ?? []).filter(entry => {
            const cat = getCat(entry.accusedId);
            if (entry.ruling || !cat?.alive || cat.rank === "Leader" || cat.rank === "Prisoner" ||
                !confirmed(entry) || entry.intent === "selfDefense" ||
                (entry.kind === "killing" && entry.intent === "deliberate" && entry.evidence !== "proven")) return false;
            if (offenses[entry.kind].severity > 1) return true;
            return state.day - entry.day <= 30 && priorCases(state, entry).length > 0;
        }).sort((a, b) => offenses[b.kind].severity - offenses[a.kind].severity || a.day - b.day);
    }

    function breachedProbation(state, entry) {
        return entry.onProbation ?? (state.discipline?.cases ?? []).some(other => other !== entry &&
            other.accusedId === entry.accusedId && other.ruling && other.ruling.id !== "no_punishment" &&
            other.ruling.day < entry.day && entry.day < other.ruling.day + probationDays);
    }

    function needsSeparation(state, entry) {
        const physical = other => other.kind === "fight" || other.kind === "severeHarm" ||
            (other.kind === "killing" && other.intent === "reckless");
        return entry.victimId && physical(entry) && (priorCases(state, entry).some(physical) ||
            (offenses[entry.kind].severity >= 3 && breachedProbation(state, entry)));
    }

    function pairKey(firstId, secondId) {
        return JSON.stringify([firstId, secondId].sort());
    }

    function separated(state, first, second) {
        const order = state.leaderMediation?.[pairKey(first.id, second.id)];
        return !!order?.separate && order.until > state.day;
    }

    function options(state, cat, entry) {
        const severity = offenses[entry.kind].severity;
        const repeats = priorCases(state, entry).length + Number(cat.discipline?.probationUntil > entry.day);
        if (cat.rank !== "Kit" && entry.kind === "killing" && entry.intent === "deliberate") {
            return [{ id: "prison", days: 360 }, { id: "exile" }];
        }
        if (cat.rank === "Kit") {
            const chores = { id: "chores", days: severity >= 3 ? 5 : repeats ? 3 : 2 };
            return severity >= 3 || repeats >= 2 ? [chores, { id: "delay", days: chores.days, moons: severity >= 3 ? 8 : 7 }] : [chores];
        }
        const confinement = severity >= 3 && breachedProbation(state, entry) ? [{ id: "confinement", days: 7 }] : [];
        const admonish = { id: "admonish" };
        if (cat.rank === "Apprentice") {
            const delay = { id: "delay", moons: severity >= 3 ? 16 : Math.min(16, 13 + repeats) };
            return severity >= 3 ? [delay, ...confinement] : severity === 2 || repeats ? [admonish, delay] : [admonish];
        }
        const chores = { id: "chores", days: Math.min(10, (severity >= 3 ? 5 : 2) + repeats * 2) };
        return severity >= 3 || repeats >= 2 ? [chores, ...confinement] : severity === 2 || repeats ? [admonish, chores] :
            [{ id: "warn" }, admonish];
    }

    function recommended(state, cat, entry, choices) {
        return choices.find(choice => choice.id === "confinement") ?? choices[Number(choices.length > 1 && (priorCases(state, entry).length > 0 ||
            cat.discipline?.probationUntil > entry.day) && entry.kind !== "killing")];
    }

    function sentenceLabel(sentence) {
        const details = [sentence.moons && `until ${sentence.moons} moons`, sentence.days &&
            `${sentence.days} ${["prison", "confinement"].includes(sentence.id) ? "days" : "days of chores"}`].filter(Boolean);
        return `${labels[sentence.id]}${details.length ? ` (${details.join(", ")})` : ""}`;
    }

    function progressAge(cat) {
        const kit = cat.rank === "Kit";
        return Math.max(kit ? 6 : 12, (kit ? cat.discipline?.apprenticeMoon : cat.discipline?.examMoon) ?? 0);
    }

    function apply(state, cat, entry, leader, sentence, cast) {
        if (entry.ruling || cat.rank === "Leader" || !confirmed(entry)) return;
        const separate = needsSeparation(state, entry) && sentence.id !== "exile" &&
            cast.some(member => member.alive && member.id === entry.victimId);
        entry.ruling = { ...sentence, day: state.day, leaderId: leader.id };
        if (sentence.id === "no_punishment") return;
        const discipline = cat.discipline ??= {};
        discipline.probationUntil = state.day + probationDays;
        delete discipline.supervisionReleased;
        discipline.response = null;
        discipline.reviewDay = state.day + 7;
        discipline.caseId = entry.id;
        if (sentence.days && ["chores", "delay"].includes(sentence.id)) {
            discipline.chores = Math.max(discipline.chores ?? 0, sentence.days);
        }
        if (separate) {
            const orders = state.leaderMediation ??= {};
            const key = pairKey(cat.id, entry.victimId);
            const until = Math.max(orders[key]?.until ?? 0, discipline.probationUntil);
            orders[key] = { until, separate: true };
            entry.ruling.separatedUntil = until;
        }
        if (sentence.moons) {
            const key = cat.rank === "Kit" ? "apprenticeMoon" : "examMoon";
            discipline[key] = Math.max(discipline[key] ?? 0, sentence.moons);
        }
        const respect = { warn: 1, admonish: 5, chores: 6, delay: 7, confinement: 8, prison: 10, exile: 12 }[sentence.id];
        cat.respect = Math.max(0, (cat.respect ?? 50) - respect);
        for (const witness of cast) {
            if (witness === cat || witness.rank === "Prisoner") continue;
            const saw = entry.witnessIds.includes(witness.id) || entry.victimId === witness.id;
            const supportive = Relationships.trustToward(witness, cat) >= 70 && !saw;
            if (supportive) continue;
            Leadership.adjustRespect(witness, cat, -(saw ? respect : Math.ceil(respect / 2)));
            if (saw && offenses[entry.kind].severity >= 2) {
                Relationships.setRelationship(witness, cat, Relationships.relationship(witness, cat) - 2,
                    Relationships.relationship(cat, witness));
            }
        }
    }

    function react(cat, leader, response, fair, day) {
        const discipline = cat.discipline;
        const traits = [cat.personality, cat.secondaryPersonality];
        const bias = traits.reduce((score, trait) => score +
            (["gentle", "patient", "helpful", "loyal"].includes(trait) ? 2 :
                ["proud", "stubborn", "bold", "ambitious"].includes(trait) ? -2 : 0), 0);
        const score = bias + (fair ? 2 : -3) + (leader ? (Relationships.trustToward(cat, leader) - 50) / 15 : 0) +
            ({ apologize: 6, contest: -2, comply: 0, refuse: -7 }[response] ?? 0);
        discipline.response = score >= 3 ? "rehabilitated" : score <= -3 ? "resentful" : "compliant";
        discipline.behaviorUntil = day + 60;
        return discipline.response;
    }

    function aggression(cat, day) {
        const discipline = cat.discipline;
        if (discipline?.behaviorUntil > day) {
            if (discipline.response === "rehabilitated") return .35;
            if (discipline.response === "resentful") return 1.6;
        }
        return onProbation(cat, day) ? .5 : 1;
    }

    function supervisedKit(cat, day) {
        return cat.rank === "Kit" && onProbation(cat, day) && !cat.discipline.supervisionReleased;
    }

    function releaseKitSupervision(state, cat) {
        if (!supervisedKit(cat, state.day) || cat.discipline.chores > 0 ||
            state.day < cat.discipline.probationUntil - probationDays + cleanKitDays) return false;
        const recentOffense = (state.discipline?.cases ?? []).some(entry => entry.accusedId === cat.id &&
            confirmed(entry) && entry.intent !== "selfDefense" && state.day - entry.day < cleanKitDays);
        if (recentOffense) return false;
        cat.discipline.supervisionReleased = true;
        return true;
    }

    function hasChores(cat, day) {
        return cat.discipline?.lastChoreDay === day;
    }

    function deposition(state, leader, voters) {
        if (!leader || !voters.length || (leader.nextDepositionDay ?? 0) > state.day) return null;
        const behavior = (state.discipline?.cases ?? []).filter(entry => entry.accusedId === leader.id && !entry.ruling && confirmed(entry) &&
            entry.intent !== "selfDefense" && state.day - entry.day <= 90);
        const qualifying = behavior.some(entry => offenses[entry.kind].severity >= 3) ||
            behavior.filter(entry => entry.kind === "fight").length >= 2;
        const averagesLow = voters.reduce((sum, cat) => sum + Leadership.respectToward(cat, leader), 0) / voters.length < 40 &&
            voters.reduce((sum, cat) => sum + Relationships.trustToward(cat, leader), 0) / voters.length < 40;
        if (!qualifying || !averagesLow) {
            delete leader.disciplineConcernDay;
            return null;
        }
        leader.disciplineConcernDay ??= state.day;
        return state.day - leader.disciplineConcernDay >= 3 ? behavior : null;
    }

    return { record, pending, options, recommended, sentenceLabel, progressAge, apply, react, hasChores, aggression,
        deposition, pairKey, separated, supervisedKit, releaseKitSupervision, label: entry => offenses[entry.kind].label };
})();
