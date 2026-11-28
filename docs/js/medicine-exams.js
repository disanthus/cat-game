window.MedicineExams = (() => {
    const MIN_AGE = 12;
    const RETRY_DAYS = 15;
    const requiredSkills = { healing: 4, hunting: 3 };

    function isCandidate(cat) {
        return cat.rank === "Apprentice" && cat.medicineTrack;
    }

    function canAttempt(cat, day) {
        const exam = cat.medicineExam;
        return isCandidate(cat) && cat.age >= MIN_AGE && !exam?.promoteDay && (exam?.retryDay ?? 0) <= day;
    }

    function supervisor(cat, cats, available) {
        const candidates = cats.filter(other => other !== cat && available(other));
        return candidates.find(other => other.rank === "Medicine Cat" && other.id === cat.mentorId) ??
            candidates.find(other => other.rank === "Medicine Cat") ??
            candidates.find(other => other.rank === "Leader");
    }

    function questions() {
        const conditions = new Set(ClanHerbs.medicinal.flatMap(herb => herb.treats));
        return [...conditions].map(id => ({
            name: CatConditions.nameFor(id),
            remedies: ClanHerbs.remedies({ condition: { id } })
        }));
    }

    function quizResult(answers) {
        const cases = questions();
        const missed = cases.filter(({ remedies }, index) => !remedies.some(herb => herb.id === answers[index]));
        return {
            passed: missed.length <= 1,
            detail: `Scored ${cases.length - missed.length}/${cases.length} on the herb quiz.`,
            review: missed.map(({ name, remedies }) => `${name}: ${remedies.map(herb => herb.name).join(" or ")}`).join(" · ")
        };
    }

    function practicalResult(cat) {
        const healing = CatConditions.skill(cat, "healing") >= requiredSkills.healing;
        const hunting = CatConditions.skill(cat, "hunting") >= requiredSkills.hunting;
        return {
            passed: healing && hunting,
            caughtPrey: hunting,
            detail: `${cat.name} ${healing ? "demonstrated how to treat a patient" : "struggled to demonstrate patient care"} and ${hunting
                ? "brought back prey" : "returned from the hunt empty-pawed"}.`
        };
    }

    function trainingFocus(cat) {
        if (!isCandidate(cat) || cat.age < MIN_AGE || cat.medicineExam?.promoteDay) return null;
        return Object.keys(requiredSkills).find(skill => (cat.skills[skill] ?? 0) < requiredSkills[skill]) ?? null;
    }

    function finish(cat, examiner, result, day) {
        cat.medicineExam = result.passed
            ? { promoteDay: day + 1, supervisorId: examiner.id }
            : { retryDay: day + RETRY_DAYS };
        const next = result.passed
            ? "The naming ceremony at Moonpool Hollow is tomorrow."
            : `Next attempt on Day ${cat.medicineExam.retryDay}.`;
        return `${cat.name} ${result.passed ? "passed" : "failed"} the medicine cat exam under ${examiner.name}. ${result.detail} ${next}`;
    }

    function status(cat, day) {
        const exam = cat.medicineExam;
        if (exam?.promoteDay) return `Passed. Naming ceremony at Moonpool Hollow on Day ${exam.promoteDay}.`;
        if (cat.age < MIN_AGE) return `Exams begin at ${MIN_AGE} moons.`;
        if (exam?.retryDay > day) return `Next attempt on Day ${exam.retryDay}.`;
        return exam?.answers?.length ? "Herb quiz in progress." : "Eligible for the medicine cat exam.";
    }

    return { isCandidate, canAttempt, supervisor, questions, quizResult, practicalResult, trainingFocus, finish, status };
})();
