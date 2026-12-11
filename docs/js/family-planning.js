window.FamilyPlanning = (() => {
    function knownFinding(subject, viewer) {
        return subject?.fertilityFinding?.viewerIds?.includes(viewer?.id)
            ? subject.fertilityFinding.result : null;
    }

    function assess(subject, healer) {
        const finding = subject.fertilityFinding ??= {
            result: subject.infertile ? "infertile" : "no_barrier",
            viewerIds: [subject.id]
        };
        if (!finding.viewerIds.includes(healer.id)) finding.viewerIds.push(healer.id);
        return finding.result;
    }

    function disclose(subject, mate) {
        if (!knownFinding(subject, subject) || knownFinding(subject, mate) ||
            !ClanAdoptions.areMates(subject, mate) || Relationships.trustToward(subject, mate) < 50) return false;
        subject.fertilityFinding.viewerIds.push(mate.id);
        return true;
    }

    function canConceive(first, second, chance) {
        const roll = chance(first.fertility * second.fertility / 10000);
        return roll && !first.infertile && !second.infertile;
    }

    function knownBarrier(first, second, viewer) {
        return [first, second].some(cat => knownFinding(cat, viewer) === "infertile");
    }

    return { knownFinding, assess, disclose, canConceive, knownBarrier };
})();
