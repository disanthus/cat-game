window.CatRenderer = (() => {
    const artworkBases = Object.create(null);
    const imagesBySource = new Map();
    const portraits = new Map();
    const canvasRenders = new WeakMap();
    const portraitWidth = 320;
    const profileWidth = 960;
    const portraitCacheLimit = 160;

    function loadArtworkBase(name, baseSrc, silhouetteSrc) {
        artworkBases[name] = {
            base: baseSrc,
            silhouette: silhouetteSrc,
            patterns: Object.create(null),
            markings: Object.create(null),
            eyes: {}
        };
        portraits.clear();
    }

    function loadArtworkPattern(artworkName, name, src) {
        artworkBases[artworkName].patterns[name] = src;
        portraits.clear();
    }

    function loadArtworkMarking(artworkName, name, src) {
        artworkBases[artworkName].markings[name] = src;
        portraits.clear();
    }

    function loadArtworkEyes(artworkName, leftSrc, rightSrc) {
        artworkBases[artworkName].eyes = { left: leftSrc, right: rightSrc };
        portraits.clear();
    }

    function loadPattern(name, src) {
        loadArtworkPattern("default", name, src);
    }

    function imageLayer(src) {
        if (!src) return null;
        if (imagesBySource.has(src)) return imagesBySource.get(src);

        const image = new Image();
        const layer = { image: null, pending: null };
        layer.pending = new Promise(resolve => {
            const finish = (loaded) => {
                layer.image = loaded ? image : null;
                layer.pending = null;
                resolve();
            };
            image.onload = () => finish(true);
            image.onerror = () => {
                console.error(`Could not load cat artwork: ${src}`);
                finish(false);
            };
        });
        imagesBySource.set(src, layer);
        image.src = src;
        return layer;
    }

    function drawWhenReady(canvas, sources, draw, request = canvasRenders.get(canvas)) {
        const layers = sources.map(imageLayer);
        const pending = layers.flatMap(layer => layer?.pending ? [layer.pending] : []);
        const finish = () => {
            if (canvasRenders.get(canvas) === request) draw(layers.map(layer => layer?.image));
        };
        if (pending.length) return Promise.all(pending).then(finish);
        finish();
    }

    function artworkSources(artwork, pattern, marking) {
        return [artwork.base, artwork.silhouette, artwork.patterns[pattern],
            artwork.markings[marking], artwork.eyes.left, artwork.eyes.right];
    }

    loadArtworkBase("default", "assets/cats/body/cat-base.png", "assets/cats/body/cat-silhouette.png");
    loadArtworkEyes("default", "assets/cats/eyes/left-eye.png", "assets/cats/eyes/right-eye.png");

    const EYE_COLORS = {
        blue: "#6595C4",
        green: "#75A86B",
        amber: "#C58B35",
        gold: "#E0B94F",
        copper: "#A95F36"
    };

    const COAT_VARIATIONS = {
        black: [
            "#1b1b20",
            "#17171d",
            "#282830",
            "#303039",
            "#393A40",
            "#45464A",
            "#292A30"
        ],

        chocolate: [
            "#68432F",
            "#4e3527",
            "#4b3021",
            "#79513A",
            "#895D43",
            "#704B3B"
        ],

        blue: [
            "#71818F",
            "#82909D",
            "#929EAA",
            "#667786",
            "#78848f",
            "#9ba6b1",
            "#a9b7c5"

        ],

        lilac: [
            "#A99AA8",
            "#B9A9B6",
            "#b9b5b9",
            "#C4B5BF",
            "#d3c9d0"
        ],

        red: [
            "#b84d32",
            "#B85D32",
            "#C87542",
            "#c46022",
            "#D4864E",
            "#E0955B",
            "#A94F2D"
        ],

        cream: [
            "#E8D5A7",
            "#F0DDB7",
            "#e7ddc8",
            "#F4E5C5",
            "#DDC89B"
        ],

        white: [
            "#EEEDEA",
            "#F5F2E9",
            "#f0f0f0",
            "#f3f3f3",
            "#E5E1D8"
        ]
    };

    function chooseCoatColor(base) {
        const variations = COAT_VARIATIONS[base];

        if (!variations) {
            return "#808080";
        }

        return variations[
            Math.floor(Math.random() * variations.length)
        ];
    }

    // Source rectangles frame the ears and face on each pose's artwork.
    const adultShorthairCrop = { x: 1790, y: 600, width: 690, height: 621 };
    const apprenticeCrop = { x: 1540, y: 945, width: 610, height: 549 };
    const kittenCrop = { x: 990, y: 1055, width: 625, height: 563 };
    const iconCrops = {
        "sh-adult": adultShorthairCrop,
        "lh-adult": { x: 0, y: 600, width: 830, height: 747 },
        "sh-apprentice": apprenticeCrop,
        "lh-apprentice": apprenticeCrop,
        "sh-kitten": kittenCrop,
        "lh-kitten": kittenCrop
    };

    // Frame the union of each pose's outline and body mask with a little padding.
    const apprenticeBodyCrop = { x: 96, y: 966, width: 2028, height: 1240 };
    const kittenBodyCrop = { x: 1020, y: 1086, width: 934, height: 1116 };
    const bodyCrops = {
        "sh-adult": { x: 176, y: 0, width: 2280, height: 2208 },
        "lh-adult": { x: 0, y: 632, width: 2636, height: 1574 },
        "sh-apprentice": apprenticeBodyCrop,
        "lh-apprentice": apprenticeBodyCrop,
        "sh-kitten": kittenBodyCrop,
        "lh-kitten": kittenBodyCrop
    };

    function drawLayer(ctx, image, crop) {
        if (!image) return;
        const { width, height } = ctx.canvas;
        if (crop) {
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
        } else {
            ctx.drawImage(image, 0, 0, width, height);
        }
    }

    function tintMask(ctx, image, color, crop) {
        drawLayer(ctx, image, crop);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.globalCompositeOperation = "source-over";
    }

    function paintEyes(ctx, left, right, leftColor, rightColor, crop) {
        if (!left && !right) return;

        // Tint each eye in isolation so the mask does not affect the rest of the portrait.
        const scratch = document.createElement("canvas");
        scratch.width = ctx.canvas.width;
        scratch.height = ctx.canvas.height;
        const mask = scratch.getContext("2d");
        for (const [image, color] of [[left, leftColor], [right, rightColor]]) {
            if (!image) continue;
            mask.clearRect(0, 0, scratch.width, scratch.height);
            tintMask(mask, image, EYE_COLORS[color] || EYE_COLORS.blue, crop);
            ctx.drawImage(scratch, 0, 0);
        }
    }

    function paintBase(ctx, base, silhouette, pattern, coatColor, crop) {
        tintMask(ctx, silhouette, coatColor, crop);
        drawLayer(ctx, pattern, crop);
        drawLayer(ctx, base, crop);
    }

    function paintCat(canvas, layers, coatColor, leftColor, rightColor, crop, outputWidth) {
        const [base, silhouette, pattern, marking, left, right] = layers;
        if (!base || !silhouette) return false;

        canvas.width = crop ? outputWidth : base.naturalWidth;
        canvas.height = crop ? Math.round(outputWidth * crop.height / crop.width) : base.naturalHeight;
        const ctx = canvas.getContext("2d");
        paintBase(ctx, base, silhouette, pattern, coatColor, crop);
        drawLayer(ctx, marking, crop);
        paintEyes(ctx, left, right, leftColor, rightColor, crop);
        drawLayer(ctx, base, crop);
        return true;
    }

    function paintCachedPortrait(canvas, key) {
        const portrait = portraits.get(key);
        if (!portrait) return false;
        portraits.delete(key);
        portraits.set(key, portrait);
        canvas.width = portrait.width;
        canvas.height = portrait.height;
        canvas.getContext("2d").drawImage(portrait, 0, 0);
        return true;
    }

    function renderIcon(canvas, traits, options = {}) {
        const artworkName = options.artwork || "default";
        const artwork = artworkBases[artworkName];
        if (!artwork) return;

        const { whiteMarking, eyeColor, rightEyeColor } = traits;
        const coatColor = traits.coatShade || chooseCoatColor(traits.base);
        const sources = artworkSources(artwork, traits.pattern, whiteMarking);
        const key = JSON.stringify([artworkName, sources, coatColor, eyeColor, rightEyeColor]);
        const request = {};
        canvasRenders.set(canvas, request);
        if (paintCachedPortrait(canvas, key)) return;

        return drawWhenReady(canvas, sources, layers => {
            if (paintCachedPortrait(canvas, key)) return;
            const portrait = document.createElement("canvas");
            const crop = iconCrops[artworkName] ?? adultShorthairCrop;
            if (!paintCat(portrait, layers, coatColor, eyeColor, rightEyeColor, crop, portraitWidth)) return;

            portraits.set(key, portrait);
            if (portraits.size > portraitCacheLimit) portraits.delete(portraits.keys().next().value);
            paintCachedPortrait(canvas, key);
        }, request);
    }

    function renderCat(canvas, traits, options = {}) {
        const artworkName = options.artwork || "default";
        const artwork = artworkBases[artworkName];
        if (!artwork) return;

        const coatColor = traits.coatShade || chooseCoatColor(traits.base);
        const request = {};
        canvasRenders.set(canvas, request);
        const crop = options.frameBody ? bodyCrops[artworkName] : undefined;
        return drawWhenReady(canvas, artworkSources(artwork, traits.pattern, traits.whiteMarking),
            layers => paintCat(canvas, layers, coatColor, traits.eyeColor, traits.rightEyeColor, crop, profileWidth), request);
    }

    function renderEyes(canvas, leftColor, rightColor, artworkName = "default") {
        const eyes = artworkBases[artworkName]?.eyes;
        if (!eyes) return;
        return drawWhenReady(canvas, [eyes.left, eyes.right], ([left, right]) => {
            paintEyes(canvas.getContext("2d"), left, right, leftColor, rightColor);
        });
    }

    function renderMarkings(canvas, markingName, artworkName = "default") {
        const src = artworkBases[artworkName]?.markings[markingName];
        if (!src) return;
        return drawWhenReady(canvas, [src], ([marking]) => drawLayer(canvas.getContext("2d"), marking));
    }

    function renderBase(canvas, coatColor = "#808080", patternName = null, artworkName = "default") {
        const artwork = artworkBases[artworkName];
        if (!artwork) return;
        const request = {};
        canvasRenders.set(canvas, request);
        return drawWhenReady(canvas, [artwork.base, artwork.silhouette, artwork.patterns[patternName]],
            ([base, silhouette, pattern]) => {
                if (!base || !silhouette) return;
                canvas.width = base.naturalWidth;
                canvas.height = base.naturalHeight;
                paintBase(canvas.getContext("2d"), base, silhouette, pattern, coatColor);
            }, request);
    }

    function renderCoat(canvas, color) {
        const artwork = artworkBases.default;
        const request = {};
        canvasRenders.set(canvas, request);
        return drawWhenReady(canvas, [artwork.base, artwork.silhouette], ([base, silhouette]) => {
            if (!base || !silhouette) return;
            canvas.width = base.naturalWidth;
            canvas.height = base.naturalHeight;
            const ctx = canvas.getContext("2d");
            paintBase(ctx, base, silhouette, null, "#808080");
            ctx.globalCompositeOperation = "multiply";
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.globalCompositeOperation = "destination-in";
            drawLayer(ctx, base);
            ctx.globalCompositeOperation = "source-over";
        }, request);
    }

    // ART LOADERS //
    // adult shorthair
    loadArtworkBase("sh-adult",
        "assets/cats/body/cat-base.png",
        "assets/cats/body/cat-silhouette.png"
    );
    loadArtworkEyes(
        "sh-adult",
        "assets/cats/eyes/left-eye.png",
        "assets/cats/eyes/right-eye.png"
    );
    loadArtworkPattern("sh-adult",
        "tabby",
        "assets/cats/patterns/tabby.png"
    );
    loadArtworkMarking("sh-adult",
        "bootfl",
        "assets/cats/markings/bootfl.png"
    );
    loadArtworkMarking("sh-adult",
        "maskmantle",
        "assets/cats/markings/maskmantle.png"
    );
    loadArtworkMarking("sh-adult",
        "piebald",
        "assets/cats/markings/piebald.png"
    );
    loadArtworkMarking("sh-adult",
        "van",
        "assets/cats/markings/van.png"
    );
    loadArtworkMarking("sh-adult",
        "van-2",
        "assets/cats/markings/van2.png"
    );
    loadArtworkMarking("sh-adult",
        "mustache",
        "assets/cats/markings/stache.png"
    );
    loadArtworkMarking("sh-adult",
        "sansa",
        "assets/cats/markings/sansa.png"
    );
    loadArtworkMarking("sh-adult",
        "winter",
        "assets/cats/markings/winter.png"
    );
    loadArtworkMarking("sh-adult",
        "socks-bib",
        "assets/cats/markings/socks-bib.png"
    );
    loadArtworkMarking("sh-adult",
        "tuxedo",
        "assets/cats/markings/tuxedo.png"
    );
    loadArtworkMarking("sh-adult",
        "socks-full",
        "assets/cats/markings/socks-full.png"
    );
    loadArtworkMarking("sh-adult",
        "white",
        "assets/cats/markings/white.png"
    );

    // adult longhair
    loadArtworkBase("lh-adult",
        "assets/cats/body/adult-lh-base.png",
        "assets/cats/body/adult-lh-silhouette.png"
    );
    loadArtworkEyes("lh-adult",
        "assets/cats/eyes/adult-lh-l-eye.png",
        "assets/cats/eyes/adult-lh-r-eye.png"
    );
    loadArtworkPattern("lh-adult",
        "tabby",
        "assets/cats/patterns/adult-lh-tabby.png"
    );
    loadArtworkMarking("lh-adult",
        "maskmantle",
        "assets/cats/markings/adult-lh-maskmantle.png"
    );
    loadArtworkMarking("lh-adult",
        "piebald",
        "assets/cats/markings/adult-lh-piebald.png"
    );
    loadArtworkMarking("lh-adult",
        "van",
        "assets/cats/markings/adult-lh-van.png"
    );
    loadArtworkMarking("lh-adult",
        "van-2",
        "assets/cats/markings/adult-lh-van2.png"
    );
    loadArtworkMarking("lh-adult",
        "mustache",
        "assets/cats/markings/adult-lh-stache.png"
    );
    loadArtworkMarking("lh-adult",
        "sansa",
        "assets/cats/markings/adult-lh-sansa.png"
    );
    loadArtworkMarking("lh-adult",
        "winter",
        "assets/cats/markings/adult-lh-winter.png"
    );
    loadArtworkMarking("lh-adult",
        "socks-bib",
        "assets/cats/markings/adult-lh-socks-bib.png"
    );
    loadArtworkMarking("lh-adult",
        "tuxedo",
        "assets/cats/markings/adult-lh-tuxedo.png"
    );
    loadArtworkMarking("lh-adult",
        "socks-full",
        "assets/cats/markings/adult-lh-socks.png"
    );
    loadArtworkMarking("lh-adult",
        "white",
        "assets/cats/markings/adult-lh-white.png"
    );

    // apprentice longhair
    loadArtworkBase("lh-apprentice",
        "assets/cats/body/app-lh-base.png",
        "assets/cats/body/app-silhouette-lh.png"
    );
    loadArtworkEyes("lh-apprentice",
        "assets/cats/eyes/app-lh-l-eye.png",
        "assets/cats/eyes/app-lh-r-eye.png"
    )
    loadArtworkPattern("lh-apprentice",
        "tabby",
        "assets/cats/patterns/applh-tabby.png"
    );
    loadArtworkMarking("lh-apprentice",
        "maskmantle",
        "assets/cats/markings/lh-app-maskmantle.png"
    );

    // apprentice shorthair (PLACEHOLDER!!)
    loadArtworkBase("sh-apprentice",
        "assets/cats/body/app-lh-base.png",
        "assets/cats/body/app-silhouette-lh.png"
    );
    loadArtworkEyes("sh-apprentice",
        "assets/cats/eyes/app-lh-l-eye.png",
        "assets/cats/eyes/app-lh-r-eye.png"
    )
    loadArtworkPattern("sh-apprentice",
        "tabby",
        "assets/cats/patterns/applh-tabby.png"
    );
    loadArtworkMarking("sh-apprentice",
        "maskmantle",
        "assets/cats/markings/lh-app-maskmantle.png"
    );

    // kit longhair (MANTLE MISSING!!!)
    loadArtworkBase("lh-kitten",
        "assets/cats/body/kit-base.png",
        "assets/cats/body/kit-silhouette.png"
    );
    loadArtworkEyes("lh-kitten",
        "assets/cats/eyes/kit-l-eye.png",
        "assets/cats/eyes/kit-r-eye.png"
    )
    loadArtworkPattern("lh-kitten",
        "tabby",
        "assets/cats/patterns/kit-tabby.png"
    )

    loadArtworkMarking("lh-kitten",
        "bootfl",
        "assets/cats/markings/kit-bootfl.png"
    )

    loadArtworkMarking("lh-kitten",
        "maskmantle",
        "assets/cats/markings/kit-maskmantle.png"
    )

    loadArtworkMarking("lh-kitten",
        "piebald",
        "assets/cats/markings/kit-piebald.png"
    )

    loadArtworkMarking("lh-kitten",
        "sansa",
        "assets/cats/markings/kit-sansa.png"
    )

    loadArtworkMarking("lh-kitten",
        "socks-bib",
        "assets/cats/markings/kit-socks-bib.png"
    )

    loadArtworkMarking("lh-kitten",
        "socks-full",
        "assets/cats/markings/kit-socks-full.png"
    )

    loadArtworkMarking("lh-kitten",
        "mustache",
        "assets/cats/markings/kit-stache.png"
    )

    loadArtworkMarking("lh-kitten",
        "van",
        "assets/cats/markings/kit-van.png"
    )

    loadArtworkMarking("lh-kitten",
        "tuxedo",
        "assets/cats/markings/kit-tuxedo.png"
    )

    loadArtworkMarking("lh-kitten",
        "van-2",
        "assets/cats/markings/kit-van2.png"
    )

    loadArtworkMarking("lh-kitten",
        "white",
        "assets/cats/markings/kit-white.png"
    )

    loadArtworkMarking("lh-kitten",
        "winter",
        "assets/cats/markings/kit-winter.png"
    )

    // kit shorthair (PLACEHOLDER!!)
    loadArtworkBase("sh-kitten",
        "assets/cats/body/kit-base.png",
        "assets/cats/body/kit-silhouette.png"
    );
    loadArtworkEyes("sh-kitten",
        "assets/cats/eyes/kit-l-eye.png",
        "assets/cats/eyes/kit-r-eye.png"
    )
    loadArtworkPattern("sh-kitten",
        "tabby",
        "assets/cats/patterns/kit-tabby.png"
    )

    loadArtworkMarking("sh-kitten",
        "bootfl",
        "assets/cats/markings/kit-bootfl.png"
    )

    loadArtworkMarking("sh-kitten",
        "maskmantle",
        "assets/cats/markings/kit-maskmantle.png"
    )

    loadArtworkMarking("sh-kitten",
        "piebald",
        "assets/cats/markings/kit-piebald.png"
    )

    loadArtworkMarking("sh-kitten",
        "sansa",
        "assets/cats/markings/kit-sansa.png"
    )

    loadArtworkMarking("sh-kitten",
        "socks-bib",
        "assets/cats/markings/kit-socks-bib.png"
    )

    loadArtworkMarking("sh-kitten",
        "socks-full",
        "assets/cats/markings/kit-socks-full.png"
    )

    loadArtworkMarking("sh-kitten",
        "mustache",
        "assets/cats/markings/kit-stache.png"
    )

    loadArtworkMarking("sh-kitten",
        "van",
        "assets/cats/markings/kit-van.png"
    )

    loadArtworkMarking("sh-kitten",
        "tuxedo",
        "assets/cats/markings/kit-tuxedo.png"
    )

    loadArtworkMarking("sh-kitten",
        "van-2",
        "assets/cats/markings/kit-van2.png"
    )

    loadArtworkMarking("sh-kitten",
        "white",
        "assets/cats/markings/kit-white.png"
    )

    loadArtworkMarking("sh-kitten",
        "winter",
        "assets/cats/markings/kit-winter.png"
    )

    return {
        chooseCoatColor,
        loadArtworkBase,
        loadArtworkPattern,
        loadArtworkMarking,
        loadArtworkEyes,
        renderEyes,
        renderMarkings,
        renderBase,
        renderCat,
        renderIcon,
        loadPattern,
        renderCoat
    };
})();
