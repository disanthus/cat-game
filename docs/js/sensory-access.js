window.SensoryAccess = (() => {
    const LOSS_LEVELS = ["partial", "absent"];
    const LEVELS = ["typical", ...LOSS_LEVELS];
    const CUE_LABELS = { voice: "Close spoken cue", visual: "Visible tail signal", touch: "Touch cue" };
    const acquiredLossPenalties = {
        vision: { agility: 4, climbing: 4, hunting: 3, fighting: 3, stealth: 2, swimming: 2, healing: 3 },
        hearing: { stealth: 4, hunting: 3, fighting: 3, agility: 2 }
    };

    function normalizeSenses(senses) {
        return {
            vision: LEVELS.includes(senses?.vision) ? senses.vision : "typical",
            hearing: LEVELS.includes(senses?.hearing) ? senses.hearing : "typical"
        };
    }

    function generateSenses(random) {
        const level = () => {
            const roll = random();
            return roll < .004 ? "absent" : roll < .012 ? "partial" : "typical";
        };
        return { vision: level(), hearing: level() };
    }

    function hasSensoryLoss(cat) {
        return LOSS_LEVELS.includes(cat.senses?.vision) || LOSS_LEVELS.includes(cat.senses?.hearing);
    }

    function acquireLoss(cat, complete = false) {
        const senses = normalizeSenses(cat.senses);
        const available = ["vision", "hearing"].filter(sense => senses[sense] !== "absent");
        if (!available.length) return "";
        const sense = available[Math.floor(Math.random() * available.length)];
        senses[sense] = complete || senses[sense] === "partial" ? "absent" : "partial";
        cat.senses = senses;
        if (!cueOptions(cat).includes(cat.preferredCue)) delete cat.preferredCue;

        const changed = [];
        for (const [skill, penalty] of Object.entries(acquiredLossPenalties[sense])) {
            if (skill === "healing" && cat.rank !== "Medicine Cat" && !cat.medicineTrack) continue;
            const before = cat.skills?.[skill] ?? 0;
            if (before <= 0) continue;
            const target = cat.sensoryTrainingTargets ??= {};
            target[skill] = Math.max(target[skill] ?? 0, before);
            cat.skills[skill] = Math.max(0, before - penalty);
            changed.push(`${skill} −${before - cat.skills[skill]}`);
        }

        const loss = senses[sense] === "absent" ? "lost" : "partly lost";
        const impact = changed.length ? ` Skills dropped (${changed.join(", ")}). Training can rebuild them.` : "";
        return `${cat.name} ${loss} ${CatPronouns.get(cat).possessive} ${sense} after the infection.${impact}`;
    }

    function retrainingSkills(cat) {
        return Object.entries(cat.sensoryTrainingTargets ?? {})
            .map(([skill, target]) => [skill, target - (cat.skills?.[skill] ?? 0)])
            .filter(([, remaining]) => remaining > 0)
            .sort(([, first], [, second]) => second - first)
            .map(([skill]) => skill);
    }

    function cueOptions(cat) {
        const { vision, hearing } = normalizeSenses(cat.senses);
        const cues = [
            ["voice", hearing],
            ["visual", vision]
        ].filter(([, level]) => level !== "absent");
        cues.sort(([, first], [, second]) => LEVELS.indexOf(first) - LEVELS.indexOf(second));
        return [...cues.map(([cue]) => cue), "touch"];
    }

    function activeCue(cat) {
        const options = cueOptions(cat);
        return options.includes(cat.preferredCue) ? cat.preferredCue : options[0];
    }

    function routeApproach(cat, weather, patrol) {
        const { vision, hearing } = normalizeSenses(cat.senses);
        if (!hasSensoryLoss(cat)) return "";
        if (vision !== "typical") {
            if (!weather.trailObscured && cat.knowsPinewoodRoute) {
                return `${cat.name} followed familiar scent markers along the Pinewood trail.`;
            }
            if (patrol.length > 1 && !weather.trailObscured) {
                return `${cat.name} learned the route alongside a patrolmate, using an agreed ${CUE_LABELS[activeCue(cat)].toLowerCase()}.`;
            }
            return `${cat.name} took the marked route along the sheltered edge of Pinewood.`;
        }
        const preferred = activeCue(cat);
        const cue = weather.trailObscured && preferred === "visual" ? "touch" : preferred;
        if (patrol.length > 1) return `${cat.name} coordinated with the patrol using an agreed ${CUE_LABELS[cue].toLowerCase()}.`;
        return hearing === "partial"
            ? `${cat.name} paused at the edge of a clearing to look for movement before continuing.`
            : `${cat.name} watched for movement along the Pinewood trail.`;
    }

    function climbSetup(cat) {
        if (!hasSensoryLoss(cat)) return "";
        const route = LOSS_LEVELS.includes(cat.senses?.vision)
            ? "felt for the first footholds"
            : "nosed around for the first footholds";
        return `${cat.name} ${route} and started on an agreed ${CUE_LABELS[activeCue(cat)].toLowerCase()}.`;
    }

    function medicineSetup(healer, patient) {
        const details = [];
        if (LOSS_LEVELS.includes(healer.senses?.vision)) {
            details.push(`${healer.name} used touch and scent during the examination.`);
        }
        if (hasSensoryLoss(patient)) {
            details.push(`${healer.name} checked that ${patient.name} was ready with an agreed ${CUE_LABELS[activeCue(patient)].toLowerCase()}.`);
        }
        if (healer !== patient && LOSS_LEVELS.includes(healer.senses?.hearing)) {
            details.push(`${patient.name} signaled to ${healer.name} with an agreed ${CUE_LABELS[activeCue(healer)].toLowerCase()}.`);
        }
        return details.join(" ");
    }

    return { CUE_LABELS, normalizeSenses, generateSenses, hasSensoryLoss, acquireLoss, retrainingSkills, cueOptions, activeCue,
        routeApproach, climbSetup, medicineSetup };
})();
