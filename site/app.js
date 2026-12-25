  (function () {
    "use strict";

    var BASE_PATH = "brief.json";
    var UPDATE_PATH = "update.json";
    var LOAD_TIMEOUT_MS = 10000;
    var REFRESH_AFTER_MS = 15 * 60 * 1000;
    var DEFAULT_WINDOW_HOURS = 24;
    var MAX_UPDATE_DELAY_HOURS = 20;
    var HOUR_IN_MS = 3600 * 1000;
    var WORDS_PER_MINUTE = 220;
    var NOON_HOUR = 14;
    var DEFAULT_MORNING_EDITION = 8;
    var DEFAULT_EVENING_EDITION = 20;

    var HUE_NAMES = ["blue", "violet", "teal", "rose", "amber", "green"];
    var DEFAULT_SECTION_EMOJI = "📌";

    var SECTION_STYLES = [
      { pattern: /pr[ée]sidentielle|[ée]lection|campagne/i, emoji: "🗳️", hue: "blue" },
      { pattern: /g[ée]opolitique|international|monde|europe/i, emoji: "🌍", hue: "teal" },
      { pattern: /affaire|justice|scandale|judiciaire/i, emoji: "⚖️", hue: "rose" },
      { pattern: /[ée]conomie|finance|budget/i, emoji: "💶", hue: "amber" },
      { pattern: /s[ée]curit[ée]|immigration|terror/i, emoji: "🚨", hue: "green" },
      { pattern: /politique|institution|gouvernement|parlement/i, emoji: "🏛️", hue: "violet" }
    ];

    var app = document.getElementById("app");
    var staleNote = document.getElementById("stale-note");

    var hasRendered = false;
    var isLoading = false;
    var lastLoadedAt = 0;
    var sectionObserver = null;

    var clockFormatter = new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Europe/Paris"
    });

    var hourFormatter = new Intl.DateTimeFormat("fr-FR", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/Paris"
    });

    var dateFormatter = new Intl.DateTimeFormat("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/Paris"
    });

    document.documentElement.lang = "fr";

    /* ---------- Utilitaires ---------- */

    function createElement(tag, className, text) {
      var node = document.createElement(tag);
      if (className) {
        node.className = className;
      }
      if (text) {
        node.textContent = text;
      }
      return node;
    }

    function appendAll(parent, children) {
      children.forEach(function (child) {
        if (child) {
          parent.appendChild(child);
        }
      });
      return parent;
    }

    function asText(value) {
      if (value === null || value === undefined) {
        return "";
      }
      return String(value).trim();
    }

    function asList(value) {
      return Array.isArray(value) ? value : [];
    }

    function asObject(value) {
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    }

    function slugify(value) {
      return String(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    }

    function topicDomId(topicId) {
      return "topic-" + slugify(topicId);
    }

    function safeUrl(value) {
      try {
        var parsed = new URL(asText(value));
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          return parsed.href;
        }
      } catch (error) {
        // Une adresse illisible est simplement ignorée.
      }
      return "";
    }

    function parseDate(value) {
      var parsed = new Date(value);
      return isNaN(parsed.getTime()) ? null : parsed;
    }

    function formatClock(date) {
      return clockFormatter.format(date).replace(":", "h");
    }

    function describeAge(date) {
      var minutes = Math.round((Date.now() - date.getTime()) / 60000);
      if (minutes < 2) {
        return "à l'instant";
      }
      if (minutes < 60) {
        return "il y a " + minutes + " min";
      }
      var hours = Math.round(minutes / 60);
      if (hours < 36) {
        return "il y a " + hours + " h";
      }
      return "il y a " + Math.round(hours / 24) + " j";
    }

    function prefersReducedMotion() {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    function scrollToElement(target) {
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start"
      });
    }

    function hueClass(hue) {
      return HUE_NAMES.indexOf(hue) === -1 ? "" : "hue-" + hue;
    }

    /* ---------- Normalisation des données ---------- */

    function normalizeSource(raw) {
      var label = asText(raw && raw.label);
      if (!label) {
        return null;
      }
      return {
        kind: raw.kind === "post" ? "post" : "article",
        label: label,
        url: safeUrl(raw.url)
      };
    }

    function normalizeSourceList(value) {
      return asList(value).map(normalizeSource).filter(Boolean);
    }

    function normalizeTopic(raw, sectionIndex, topicIndex, isNew) {
      return {
        id: asText(raw.id) || "s" + sectionIndex + "t" + topicIndex,
        title: asText(raw.title),
        summary: asText(raw.summary),
        opinion: asText(raw.opinion),
        detail: asList(raw.detail).map(asText).filter(Boolean),
        sources: normalizeSourceList(raw.sources),
        isNew: isNew,
        additions: []
      };
    }

    function normalizeSections(data, isNew) {
      return asList(data.sections)
        .map(function (rawSection, sectionIndex) {
          var section = asObject(rawSection);
          var topics = asList(section.topics)
            .map(function (rawTopic, topicIndex) {
              return normalizeTopic(asObject(rawTopic), sectionIndex, topicIndex, isNew);
            })
            .filter(function (topic) {
              return topic.title;
            });

          return {
            id: asText(section.id) || "s" + sectionIndex,
            title: asText(section.title),
            raw: section,
            topics: topics
          };
        })
        .filter(function (section) {
          return section.title && section.topics.length > 0;
        });
    }

    function normalizeItems(value, isNew) {
      return asList(value)
        .map(function (raw) {
          if (typeof raw === "string") {
            return { text: asText(raw), ref: "", emoji: "", isNew: isNew };
          }
          return {
            text: asText(raw && raw.text),
            ref: asText(raw && raw.ref),
            emoji: asText(raw && raw.emoji),
            isNew: isNew
          };
        })
        .filter(function (item) {
          return item.text;
        });
    }

    function normalizeAdditions(value) {
      return asList(value)
        .map(function (raw) {
          var item = asObject(raw);
          return {
            ref: asText(item.ref),
            kind: item.kind === "correction" ? "correction" : "ajout",
            text: asText(item.text),
            sources: normalizeSourceList(item.sources)
          };
        })
        .filter(function (addition) {
          return addition.ref && addition.text;
        });
    }

    function resolveSectionStyle(rawSection, title, index) {
      var emoji = asText(rawSection.emoji);
      var hue = asText(rawSection.hue);
      var matched = null;

      SECTION_STYLES.forEach(function (style) {
        if (!matched && style.pattern.test(title)) {
          matched = style;
        }
      });

      if (!emoji) {
        emoji = matched ? matched.emoji : DEFAULT_SECTION_EMOJI;
      }
      if (HUE_NAMES.indexOf(hue) === -1) {
        hue = matched ? matched.hue : HUE_NAMES[index % HUE_NAMES.length];
      }
      return { emoji: emoji, hue: hue };
    }

    function parseEditionNumber(value, generated, fallback) {
      var parsed = parseInt(asText(value), 10);
      if (!isNaN(parsed)) {
        return parsed;
      }
      if (generated) {
        var hour = Number(hourFormatter.format(generated));
        return hour < NOON_HOUR ? DEFAULT_MORNING_EDITION : DEFAULT_EVENING_EDITION;
      }
      return fallback;
    }

    /* ---------- Fusion du brief du soir et des ajouts du matin ---------- */

    function isUpdateForBase(base, update) {
      var baseDate = asText(base.date);
      var updateDate = asText(update.baseDate);
      if (baseDate && updateDate) {
        return baseDate === updateDate;
      }
      var baseGenerated = parseDate(base.generatedAt);
      var updateGenerated = parseDate(update.generatedAt);
      if (!baseGenerated || !updateGenerated) {
        return false;
      }
      var delay = updateGenerated.getTime() - baseGenerated.getTime();
      return delay > 0 && delay < MAX_UPDATE_DELAY_HOURS * HOUR_IN_MS;
    }

    function sectionMatches(first, second) {
      return slugify(first.id) === slugify(second.id) ||
        first.title.toLowerCase() === second.title.toLowerCase();
    }

    function mergeSections(baseSections, addedSections) {
      var merged = baseSections.map(function (section) {
        return { id: section.id, title: section.title, raw: section.raw, topics: section.topics.slice() };
      });

      addedSections.forEach(function (added) {
        var target = null;
        merged.forEach(function (section) {
          if (!target && sectionMatches(section, added)) {
            target = section;
          }
        });
        if (target) {
          target.topics = target.topics.concat(added.topics);
        } else {
          merged.push(added);
        }
      });
      return merged;
    }

    function sourceKey(source) {
      return source.url || source.label;
    }

    function mergeSources(baseSources, additions) {
      var merged = baseSources.slice();
      var seen = {};
      merged.forEach(function (source) {
        seen[sourceKey(source)] = true;
      });
      additions.forEach(function (addition) {
        addition.sources.forEach(function (source) {
          var key = sourceKey(source);
          if (!seen[key]) {
            seen[key] = true;
            merged.push(source);
          }
        });
      });
      return merged;
    }

    function attachAdditions(sections, additions) {
      var byTopic = {};
      additions.forEach(function (addition) {
        byTopic[addition.ref] = (byTopic[addition.ref] || []).concat([addition]);
      });
      sections.forEach(function (section) {
        section.topics.forEach(function (topic) {
          topic.additions = byTopic[topic.id] || [];
          topic.sources = mergeSources(topic.sources, topic.additions);
        });
      });
    }

    function buildView(baseData, updateData) {
      var base = asObject(baseData);
      var update = updateData && isUpdateForBase(base, asObject(updateData))
        ? asObject(updateData)
        : null;

      var baseGenerated = parseDate(base.generatedAt);
      var updateGenerated = update ? parseDate(update.generatedAt) : null;

      var sections = normalizeSections(base, false);
      if (update) {
        sections = mergeSections(sections, normalizeSections(update, true));
        attachAdditions(sections, normalizeAdditions(update.updates));
      }
      sections.forEach(function (section, index) {
        section.style = resolveSectionStyle(section.raw, section.title, index);
      });

      var updateEdition = update
        ? parseEditionNumber(update.edition, updateGenerated, DEFAULT_MORNING_EDITION)
        : 0;

      return {
        hasUpdate: Boolean(update),
        base: base,
        update: update,
        baseGenerated: baseGenerated,
        generated: updateGenerated || baseGenerated,
        editionNumber: update
          ? updateEdition
          : parseEditionNumber(base.edition, baseGenerated, DEFAULT_EVENING_EDITION),
        updateEdition: updateEdition,
        dateLabel: asText(update && update.dateLabel) || asText(base.dateLabel),
        period: update
          ? asText(update.period) || "nouveautés depuis le brief d'hier soir"
          : asText(base.period),
        postsAnalysed: Number(base.postsAnalysed || 0) + Number(update ? update.postsAnalysed || 0 : 0),
        isSample: Boolean(base.sample) || Boolean(update && update.sample),
        alert: update ? [base.alert && "Soir · " + base.alert, update.alert && "Matin · " + update.alert].filter(Boolean).join(" / ") : asText(base.alert),
        sections: sections,
        essentialBase: normalizeItems(base.essential, false),
        essentialUpdate: update ? normalizeItems(update.essential, true) : [],
        changed: normalizeItems(base.changed, false),
        brief: normalizeItems(base.brief, false).concat(update ? normalizeItems(update.brief, true) : []),
        watch: normalizeItems(base.watch, false).concat(update ? normalizeItems(update.watch, true) : []),
        sourcesArticles: asList(base.sourcesArticles).concat(update ? asList(update.sourcesArticles) : []),
        sourcesAccounts: asList(base.sourcesAccounts).concat(update ? asList(update.sourcesAccounts) : [])
      };
    }

    function indexTopics(sections) {
      var index = {};
      sections.forEach(function (section) {
        section.topics.forEach(function (topic) {
          index[topic.id] = section.style;
        });
      });
      return index;
    }

    /* ---------- Temps de lecture ---------- */

    function countWords(text) {
      return asText(text).split(/\s+/).filter(Boolean).length;
    }

    function toMinutes(words) {
      return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
    }

    function measureReading(view) {
      var totals = { core: 0, detail: 0, fresh: 0 };

      function addCore(words, isNew) {
        totals.core += words;
        if (isNew) {
          totals.fresh += words;
        }
      }

      var items = view.essentialBase.concat(view.essentialUpdate, view.changed, view.brief, view.watch);
      items.forEach(function (item) {
        addCore(countWords(item.text), item.isNew);
      });

      view.sections.forEach(function (section) {
        section.topics.forEach(function (topic) {
          addCore(countWords(topic.title) + countWords(topic.summary) + countWords(topic.opinion), topic.isNew);
          topic.detail.forEach(function (paragraph) {
            totals.detail += countWords(paragraph);
            if (topic.isNew) {
              totals.fresh += countWords(paragraph);
            }
          });
          topic.additions.forEach(function (addition) {
            addCore(countWords(addition.text), true);
          });
        });
      });

      return {
        core: toMinutes(totals.core),
        full: toMinutes(totals.core + totals.detail),
        fresh: totals.fresh > 0 ? toMinutes(totals.fresh) : 0,
        hasDetail: totals.detail > 0
      };
    }

    function describeReading(reading, hasUpdate) {
      var text = "⏱ " + reading.core + " min de lecture";
      if (reading.hasDetail && reading.full > reading.core) {
        text += " · " + reading.full + " min avec les détails";
      }
      if (hasUpdate && reading.fresh > 0) {
        text += " · dont " + reading.fresh + " min de nouveautés";
      }
      return text;
    }

    /* ---------- Ouverture et fermeture des sujets ---------- */

    function setTopicExpanded(topicNode, expanded) {
      var button = topicNode.querySelector(".expand");
      var region = topicNode.querySelector(".topic-more");
      if (!button || !region) {
        return;
      }
      button.setAttribute("aria-expanded", expanded ? "true" : "false");
      button.querySelector(".expand-label").textContent = expanded ? "Replier" : "Développer";
      region.hidden = !expanded;
    }

    function captureOpenTopics() {
      var open = {};
      app.querySelectorAll(".topic").forEach(function (topicNode) {
        var button = topicNode.querySelector(".expand");
        if (button && button.getAttribute("aria-expanded") === "true") {
          open[topicNode.id] = true;
        }
      });
      return open;
    }

    function updateToggleAllLabel() {
      var button = app.querySelector(".toggle-all");
      if (!button) {
        return;
      }
      var buttons = app.querySelectorAll(".expand");
      var allOpen = buttons.length > 0;
      buttons.forEach(function (expandButton) {
        if (expandButton.getAttribute("aria-expanded") !== "true") {
          allOpen = false;
        }
      });
      button.textContent = allOpen ? "Tout replier" : "Tout déplier";
      button.dataset.allOpen = allOpen ? "true" : "false";
    }

    function toggleAllTopics() {
      var button = app.querySelector(".toggle-all");
      var shouldOpen = !button || button.dataset.allOpen !== "true";
      app.querySelectorAll(".topic").forEach(function (topicNode) {
        setTopicExpanded(topicNode, shouldOpen);
      });
      updateToggleAllLabel();
    }

    function jumpToTopic(topicId) {
      var target = document.getElementById(topicDomId(topicId));
      if (!target) {
        return;
      }
      app.querySelectorAll(".topic.is-target").forEach(function (previous) {
        previous.classList.remove("is-target");
      });
      target.classList.add("is-target");
      setTopicExpanded(target, true);
      updateToggleAllLabel();
      scrollToElement(target);
      target.focus({ preventScroll: true });
    }

    /* ---------- Bandeau d'édition ---------- */

    function buildCoverageSegments(view) {
      if (!view.baseGenerated) {
        return [];
      }

      var windowHours = Number(view.base.windowHours) || DEFAULT_WINDOW_HOURS;
      var baseStart = new Date(view.baseGenerated.getTime() - windowHours * HOUR_IN_MS);

      if (!view.hasUpdate || !view.generated) {
        return [{
          label: windowHours + " h de veille",
          start: baseStart,
          end: view.baseGenerated,
          kind: "new"
        }];
      }

      return [
        { label: "brief de la veille", start: baseStart, end: view.baseGenerated, kind: "context" },
        { label: "ajouts", start: view.baseGenerated, end: view.generated, kind: "new" }
      ];
    }

    function segmentHours(segment) {
      return Math.max(1, (segment.end.getTime() - segment.start.getTime()) / HOUR_IN_MS);
    }

    function buildCoverage(segments) {
      if (segments.length === 0) {
        return null;
      }

      var wrapper = createElement("div", "coverage");
      var description = segments.map(function (segment) {
        return segment.label + " de " + formatClock(segment.start) + " à " + formatClock(segment.end);
      });
      wrapper.setAttribute("role", "img");
      wrapper.setAttribute("aria-label", "Fenêtre couverte : " + description.join(", "));

      var track = createElement("div", "coverage-track");
      var labels = createElement("div", "coverage-labels");

      segments.forEach(function (segment, index) {
        var bar = createElement("div", "coverage-segment coverage-" + segment.kind, segment.label);
        bar.style.flex = String(segmentHours(segment));
        track.appendChild(bar);

        var cell = createElement("span");
        cell.style.flex = String(segmentHours(segment));
        cell.appendChild(createElement("span", "", formatClock(segment.start)));
        if (index === segments.length - 1) {
          cell.appendChild(createElement("span", "", formatClock(segment.end)));
        }
        labels.appendChild(cell);
      });

      return appendAll(wrapper, [track, labels]);
    }

    function buildMasthead(view, reading) {
      var isMorning = view.editionNumber < NOON_HOUR;
      var header = createElement("header", "masthead " + (isMorning ? "masthead--morning" : "masthead--evening"));
      var editionLabel = isMorning ? "☀️ Édition du matin" : "🌙 Édition du soir";

      var dateLabel = view.dateLabel || (view.generated ? dateFormatter.format(view.generated) : "");
      var strip = dateLabel ? createElement("div", "masthead-strip", dateLabel) : null;

      var number = createElement("div", "edition-number");
      number.appendChild(createElement("span", "edition-digits", String(view.editionNumber)));
      number.appendChild(createElement("span", "edition-unit", "h"));
      number.setAttribute("aria-hidden", "true");

      var meta = createElement("div", "edition-meta");
      appendAll(meta, [
        createElement("strong", "", editionLabel),
        view.period ? createElement("span", "", view.period) : null,
        createElement("span", "", describeReading(reading, view.hasUpdate))
      ]);

      var edition = appendAll(createElement("div", "edition"), [number, meta]);

      var topicCount = view.sections.reduce(function (total, section) {
        return total + section.topics.length;
      }, 0);
      var statParts = [];
      if (view.postsAnalysed > 0) {
        statParts.push(view.postsAnalysed + " posts collectés");
      }
      if (topicCount > 0) {
        statParts.push(topicCount + (topicCount > 1 ? " sujets traités" : " sujet traité"));
      }

      var footText = createElement("div", "masthead-foot-text");
      appendAll(footText, [
        statParts.length > 0 ? createElement("span", "", statParts.join(" · ")) : null,
        view.generated
          ? createElement("span", "", "bouclage à " + formatClock(view.generated) + " · " + describeAge(view.generated))
          : null
      ]);

      var foot = createElement("div", "masthead-foot");
      foot.appendChild(footText);
      if (topicCount > 0) {
        var toggle = createElement("button", "toggle-all", "Tout déplier");
        toggle.type = "button";
        toggle.dataset.allOpen = "false";
        toggle.addEventListener("click", toggleAllTopics);
        foot.appendChild(toggle);
      }

      var top = appendAll(createElement("div", "masthead-top"), [
        createElement("span", "", "L’Hermyne"),
        createElement("span", "", "Liste X · presse française")
      ]);
      var nameplate = appendAll(createElement("div", "nameplate"), [
        createElement("span", "nameplate-title", "Le Brief"),
        createElement("span", "nameplate-tag", "revue de presse et éditorial")
      ]);

      return appendAll(header, [top, nameplate, strip, edition, buildCoverage(buildCoverageSegments(view)), foot]);
    }

    /* ---------- Blocs ---------- */

    function buildBlock(options) {
      var block = createElement("section", "block " + hueClass(options.hue));
      block.id = options.id;
      if (options.decoEmoji) {
        block.style.setProperty("--deco", JSON.stringify(options.decoEmoji));
      }

      var head = createElement("div", "block-head");
      head.appendChild(createElement("span", "block-emoji", options.emoji));
      head.appendChild(createElement("h2", "block-title", options.title));
      if (options.countText) {
        head.appendChild(createElement("span", "block-count", options.countText));
      }
      block.appendChild(head);
      return block;
    }

    function buildItemText(item) {
      var text = createElement("span", "", item.text);
      if (item.isNew) {
        text.appendChild(createElement("span", "badge-new", "Nouveau"));
      }
      return text;
    }

    function buildEssential(items, knownTopics, options) {
      var block = buildBlock(options);
      var list = createElement("ol", "essential-list");

      items.forEach(function (item, index) {
        var topicStyle = item.ref ? knownTopics[item.ref] : null;
        var emoji = item.emoji || (topicStyle ? topicStyle.emoji : "🔹");
        var row = createElement("li", "essential-row " + (topicStyle ? hueClass(topicStyle.hue) : ""));
        var canJump = Boolean(topicStyle);
        var content = createElement(canJump ? "button" : "div", "essential-item");

        if (canJump) {
          content.type = "button";
          content.addEventListener("click", function () {
            jumpToTopic(item.ref);
          });
        }

        var text = buildItemText(item);
        text.className = "essential-text";

        appendAll(content, [
          createElement("span", "essential-rank", String(index + 1)),
          createElement("span", "essential-emoji", emoji),
          text,
          canJump ? createElement("span", "essential-jump", "↓") : createElement("span")
        ]);

        row.appendChild(content);
        list.appendChild(row);
      });

      block.appendChild(list);
      return block;
    }

    function buildSourceChip(source) {
      var item = createElement("li");
      var chip = createElement(source.url ? "a" : "span", "chip chip-" + source.kind);

      if (source.url) {
        chip.href = source.url;
        chip.target = "_blank";
        chip.rel = "noopener noreferrer";
      }

      if (source.kind === "post") {
        chip.appendChild(createElement("span", "chip-badge", "X"));
      } else {
        chip.appendChild(createElement("span", "", "📰"));
      }
      chip.appendChild(createElement("span", "", source.label));

      item.appendChild(chip);
      return item;
    }

    function buildChips(sources) {
      var chips = createElement("ul", "chips");
      sources.forEach(function (source) {
        chips.appendChild(buildSourceChip(source));
      });
      return chips;
    }

    function buildAddition(addition, updateEdition) {
      var isCorrection = addition.kind === "correction";
      var node = createElement("div", "addition" + (isCorrection ? " addition--correction" : ""));
      var label = (isCorrection ? "✏️ Correction de " : "➕ Ajout de ") + updateEdition + "h";

      node.appendChild(createElement("p", "addition-label", label));
      node.appendChild(createElement("p", "", addition.text));
      return node;
    }

    function setExpanded(trigger, expanded) {
      var region = document.getElementById(trigger.getAttribute("aria-controls"));
      if (!region) {
        return;
      }
      trigger.setAttribute("aria-expanded", expanded ? "true" : "false");
      region.hidden = !expanded;
    }

    function toggleExpanded(trigger) {
      setExpanded(trigger, trigger.getAttribute("aria-expanded") !== "true");
    }

    function captureOpenDisclosures() {
      var ids = [];
      app.querySelectorAll('[data-persist][aria-expanded="true"]').forEach(function (trigger) {
        ids.push(trigger.id);
      });
      return ids;
    }

    function restoreOpenDisclosures(ids) {
      ids.forEach(function (id) {
        var trigger = document.getElementById(id);
        if (trigger) {
          setExpanded(trigger, true);
        }
      });
    }

    function countLabel(count) {
      return count + (count > 1 ? " éléments" : " élément");
    }

    function buildDisclosureButton(region, label) {
      var button = createElement("button", "disclosure");
      button.type = "button";
      button.id = region.id + "-toggle";
      button.dataset.persist = "true";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", region.id);
      appendAll(button, [
        createElement("span", "expand-label", label),
        createElement("span", "expand-caret")
      ]);
      button.addEventListener("click", function () {
        toggleExpanded(button);
      });
      return button;
    }

    function buildDetailRegion(node, detail) {
      var region = createElement("div", "topic-more");
      region.id = node.id + "-more";
      region.hidden = true;
      detail.forEach(function (paragraph) {
        region.appendChild(createElement("p", "", paragraph));
      });
      return region;
    }

    function buildExpandButton(node, region) {
      var button = createElement("button", "expand");
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", region.id);
      appendAll(button, [
        createElement("span", "expand-label", "Développer"),
        createElement("span", "expand-caret")
      ]);
      button.addEventListener("click", function () {
        setTopicExpanded(node, button.getAttribute("aria-expanded") !== "true");
        updateToggleAllLabel();
      });
      return button;
    }

    function buildSourcesRegion(node, sources) {
      var region = createElement("div", "topic-sources");
      region.id = node.id + "-sources";
      region.hidden = true;
      region.appendChild(buildChips(sources));
      return region;
    }

    function buildTopicFoot(node, topic) {
      var foot = createElement("div", "topic-foot");

      if (topic.sources.length > 0) {
        var sourcesRegion = buildSourcesRegion(node, topic.sources);
        node.appendChild(sourcesRegion);
        foot.appendChild(buildDisclosureButton(sourcesRegion, "Sources (" + topic.sources.length + ")"));
      }

      if (topic.detail.length > 0) {
        var detailRegion = buildDetailRegion(node, topic.detail);
        node.insertBefore(detailRegion, node.querySelector(".topic-sources"));
        foot.appendChild(buildExpandButton(node, detailRegion));
      }

      return foot;
    }

    function buildKicker(section, topic) {
      var kicker = createElement("p", "topic-kicker");
      var sourceCount = topic.sources.length;
      kicker.appendChild(createElement("span", "", section.style.emoji + " " + section.title));
      if (sourceCount > 0) {
        kicker.appendChild(
          createElement("span", "", sourceCount + (sourceCount > 1 ? " sources" : " source"))
        );
      }
      return kicker;
    }

    function buildTopic(topic, updateEdition, section) {
      var node = createElement("article", "topic");
      node.id = topicDomId(topic.id);
      node.tabIndex = -1;

      node.appendChild(buildKicker(section, topic));
      var title = createElement("h3", "topic-title", topic.title);
      if (topic.isNew) {
        title.appendChild(createElement("span", "badge-new", "Nouveau ce matin"));
      }
      node.appendChild(title);

      if (topic.summary) {
        node.appendChild(createElement("p", "topic-summary", topic.summary));
      }

      if (topic.opinion) {
        var opinion = createElement("aside", "opinion");
        opinion.appendChild(createElement("strong", "", "Le point de vue de L’Hermyne"));
        opinion.appendChild(document.createTextNode(topic.opinion));
        node.appendChild(opinion);
      }

      topic.additions.forEach(function (addition) {
        node.appendChild(buildAddition(addition, updateEdition));
      });

      var foot = buildTopicFoot(node, topic);
      if (foot.childNodes.length > 0) {
        node.appendChild(foot);
      }

      return node;
    }

    function buildSection(section, updateEdition) {
      var count = section.topics.length;
      var block = buildBlock({
        id: "block-" + slugify(section.id),
        title: section.title,
        emoji: section.style.emoji,
        decoEmoji: section.style.emoji,
        hue: section.style.hue,
        countText: count + (count > 1 ? " sujets" : " sujet")
      });
      var list = createElement("div", "topic-list");
      section.topics.forEach(function (topic) {
        list.appendChild(buildTopic(topic, updateEdition, section));
      });
      block.appendChild(list);
      return block;
    }

    function buildItemRows(options, items, knownTopics) {
      var list = createElement("ul", "plain-list");

      items.forEach(function (item) {
        var row = createElement("li");
        var canJump = item.ref && knownTopics[item.ref];
        var content = createElement(canJump ? "button" : "div", "plain-item");

        if (canJump) {
          content.type = "button";
          content.addEventListener("click", function () {
            jumpToTopic(item.ref);
          });
        }

        appendAll(content, [
          createElement("span", "plain-marker", item.emoji || options.defaultMarker),
          buildItemText(item)
        ]);
        row.appendChild(content);
        list.appendChild(row);
      });

      return list;
    }

    function makeBlockCollapsible(block, content, options) {
      var body = createElement("div", "block-body");
      body.id = options.id + "-body";
      body.hidden = true;
      body.appendChild(content);

      var head = block.querySelector(".block-head");
      head.classList.add("block-head--toggle");
      head.id = options.id + "-toggle";
      head.dataset.persist = "true";
      head.tabIndex = 0;
      head.setAttribute("role", "button");
      head.setAttribute("aria-expanded", "false");
      head.setAttribute("aria-controls", body.id);
      head.appendChild(createElement("span", "expand-caret"));

      head.addEventListener("click", function () {
        toggleExpanded(head);
      });
      head.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleExpanded(head);
        }
      });

      block.appendChild(body);
    }

    function openCollapsedBlock(node) {
      var head = node.querySelector(".block-head--toggle");
      if (head && head.getAttribute("aria-expanded") !== "true") {
        setExpanded(head, true);
      }
    }

    function buildItemList(options, items, knownTopics) {
      var block = buildBlock(options);
      var list = buildItemRows(options, items, knownTopics);

      if (options.collapsible) {
        makeBlockCollapsible(block, list, options);
      } else {
        block.appendChild(list);
      }
      return block;
    }

    function buildSourceGroup(title, entries) {
      var group = createElement("details", "source-group");
      group.appendChild(createElement("summary", "", title + " (" + entries.length + ")"));
      var list = createElement("ul", "source-links");

      entries.forEach(function (entry) {
        var item = createElement("li");
        if (entry.url) {
          var link = createElement("a", "", entry.text);
          link.href = entry.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          item.appendChild(link);
        } else {
          item.appendChild(createElement("span", "source-note", entry.text));
        }
        list.appendChild(item);
      });

      group.appendChild(list);
      return group;
    }

    function buildSources(view) {
      var articles = view.sourcesArticles
        .map(function (raw) {
          var media = asText(raw && raw.media);
          var title = asText(raw && raw.title);
          var text = media && title ? media + " — " + title : media || title;
          return text ? { text: text, url: safeUrl(raw.url) } : null;
        })
        .filter(Boolean);

      var accounts = view.sourcesAccounts
        .map(function (raw) {
          var name = asText(raw && raw.name);
          var handle = asText(raw && raw.handle);
          var text = name && handle ? name + " · " + handle : name || handle;
          return text ? { text: text, url: safeUrl(raw.url) } : null;
        })
        .filter(Boolean);

      if (articles.length === 0 && accounts.length === 0) {
        return null;
      }

      var block = buildBlock({ id: "block-sources", title: "Sources", emoji: "📚", hue: "green" });
      var wrapper = createElement("div");
      if (articles.length > 0) {
        wrapper.appendChild(buildSourceGroup("📰 Articles et documents", articles));
      }
      if (accounts.length > 0) {
        wrapper.appendChild(buildSourceGroup("👤 Comptes et personnes cités", accounts));
      }
      block.appendChild(wrapper);
      return block;
    }

    /* ---------- Navigation ---------- */

    function buildNav(parts) {
      var nav = createElement("nav", "nav");
      nav.setAttribute("aria-label", "Rubriques du brief");
      var track = createElement("div", "nav-track");
      var chips = [];

      parts.forEach(function (part) {
        var chip = createElement("button", "nav-chip", part.emoji + " " + part.label);
        chip.type = "button";
        chip.dataset.target = part.node.id;
        chip.addEventListener("click", function () {
          openCollapsedBlock(part.node);
          scrollToElement(part.node);
        });
        chips.push(chip);
        track.appendChild(chip);
      });

      nav.appendChild(track);
      return { node: nav, track: track, chips: chips };
    }

    function highlightNavChip(navParts, targetId) {
      navParts.chips.forEach(function (chip) {
        var isActive = chip.dataset.target === targetId;
        chip.classList.toggle("is-active", isActive);
        if (isActive) {
          chip.setAttribute("aria-current", "true");
          var left = chip.offsetLeft - (navParts.track.clientWidth - chip.offsetWidth) / 2;
          navParts.track.scrollTo({ left: left, behavior: "auto" });
        } else {
          chip.removeAttribute("aria-current");
        }
      });
    }

    function watchSections(parts, navParts) {
      if (sectionObserver) {
        sectionObserver.disconnect();
        sectionObserver = null;
      }
      if (!("IntersectionObserver" in window) || parts.length === 0) {
        return;
      }

      sectionObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              highlightNavChip(navParts, entry.target.id);
            }
          });
        },
        { rootMargin: "-25% 0px -65% 0px" }
      );

      parts.forEach(function (part) {
        sectionObserver.observe(part.node);
      });
    }

    function buildFootnote(view) {
      var note = createElement("p", "footnote", "Revue de presse rédigée avec l’aide de l’IA à partir de la ");
      var link = createElement("a", "", "liste X de L’Hermyne");
      link.href = "https://x.com/i/lists/1896274078501126399";
      note.appendChild(link);
      note.appendChild(document.createTextNode(". Éditions à 8 h et 20 h, heure de Paris."));
      return note;
    }


    /* ---------- Mouvement sobre ---------- */

    var REVEAL_SELECTOR = ".topic, .block-head, .essential-row, .plain-list > li, .source-group";
    var COUNT_UP_MS = 700;
    var revealObserver = null;

    function motionAllowed() {
      return !prefersReducedMotion() && "IntersectionObserver" in window;
    }

    function revealBelowTheFold() {
      if (revealObserver) {
        revealObserver.disconnect();
        revealObserver = null;
      }
      if (!motionAllowed()) {
        return;
      }

      revealObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-in");
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { rootMargin: "0px 0px -8% 0px" }
      );

      var position = 0;
      app.querySelectorAll(REVEAL_SELECTOR).forEach(function (node) {
        if (node.getBoundingClientRect().top < window.innerHeight) {
          return;
        }
        node.style.setProperty("--i", String(position % 3));
        node.classList.add("reveal");
        revealObserver.observe(node);
        position += 1;
      });
    }

    function countUpEdition(finalValue) {
      var digits = app.querySelector(".edition-digits");
      if (!digits || !motionAllowed() || !isFinite(finalValue)) {
        return;
      }
      var startedAt = null;

      function step(now) {
        if (startedAt === null) {
          startedAt = now;
        }
        var progress = Math.min(1, (now - startedAt) / COUNT_UP_MS);
        var eased = 1 - Math.pow(1 - progress, 3);
        digits.textContent = String(Math.round(finalValue * eased));
        if (progress < 1) {
          requestAnimationFrame(step);
        }
      }

      requestAnimationFrame(step);
    }

    function setupReadingProgress() {
      if (document.getElementById("reading-progress")) {
        return;
      }
      var bar = createElement("div", "reading-progress");
      bar.id = "reading-progress";
      bar.setAttribute("aria-hidden", "true");
      document.body.appendChild(bar);

      var pending = false;

      function update() {
        pending = false;
        var scrollable = document.documentElement.scrollHeight - window.innerHeight;
        var ratio = scrollable > 0 ? window.scrollY / scrollable : 0;
        bar.style.transform = "scaleX(" + Math.min(1, Math.max(0, ratio)) + ")";
      }

      window.addEventListener(
        "scroll",
        function () {
          if (!pending) {
            pending = true;
            requestAnimationFrame(update);
          }
        },
        { passive: true }
      );
      update();
    }

    /* ---------- Rendu ---------- */

    function collectParts(view, knownTopics) {
      var parts = [];

      if (view.essentialUpdate.length > 0) {
        parts.push({
          label: "Ce matin",
          emoji: "🆕",
          node: buildEssential(view.essentialUpdate, knownTopics, {
            id: "block-ce-matin",
            title: "Ce qui change ce matin",
            emoji: "🆕",
            hue: "rose",
            countText: "depuis hier soir"
          })
        });
      }

      if (view.essentialBase.length > 0) {
        parts.push({
          label: "Essentiel",
          emoji: "🔥",
          node: buildEssential(view.essentialBase, knownTopics, {
            id: "block-essentiel",
            title: view.hasUpdate ? "L'essentiel d'hier soir" : "L'essentiel",
            emoji: "🔥",
            hue: "amber",
            countText: "classé par importance"
          })
        });
      }

      view.sections.forEach(function (section) {
        parts.push({
          label: section.title,
          emoji: section.style.emoji,
          node: buildSection(section, view.updateEdition)
        });
      });

      if (view.changed.length > 0) {
        parts.push({
          label: "Évolutions",
          emoji: "🔄",
          node: buildItemList(
            {
              id: "block-evolutions",
              title: "Ce qui a bougé",
              emoji: "🔄",
              hue: "teal",
              defaultMarker: "➡️",
              collapsible: true,
              countText: countLabel(view.changed.length)
            },
            view.changed,
            knownTopics
          )
        });
      }

      if (view.brief.length > 0) {
        parts.push({
          label: "En bref",
          emoji: "📋",
          node: buildItemList(
            {
              id: "block-en-bref",
              title: "En bref",
              emoji: "📋",
              hue: "blue",
              defaultMarker: "•",
              collapsible: true,
              countText: countLabel(view.brief.length)
            },
            view.brief,
            knownTopics
          )
        });
      }

      if (view.watch.length > 0) {
        parts.push({
          label: "À surveiller",
          emoji: "👀",
          node: buildItemList(
            {
              id: "block-a-surveiller",
              title: "À surveiller",
              emoji: "👀",
              hue: "violet",
              defaultMarker: "•",
              collapsible: true,
              countText: countLabel(view.watch.length)
            },
            view.watch,
            knownTopics
          )
        });
      }

      var sourcesBlock = buildSources(view);
      if (sourcesBlock) {
        parts.push({ label: "Sources", emoji: "📚", node: sourcesBlock });
      }
      return parts;
    }

    function render(view) {
      var openTopics = captureOpenTopics();
      var openDisclosures = captureOpenDisclosures();
      var knownTopics = indexTopics(view.sections);
      var reading = measureReading(view);
      var parts = collectParts(view, knownTopics);

      var fragment = document.createDocumentFragment();

      if (view.isSample) {
        fragment.appendChild(
          createElement(
            "p",
            "sample-note",
            "🧪 Maquette : les sujets, citations et liens ci-dessous sont fictifs. Ils servent à juger la mise en page."
          )
        );
      }
      if (view.alert) {
        fragment.appendChild(createElement("p", "alert", "⚠️ " + view.alert));
      }

      fragment.appendChild(buildMasthead(view, reading));

      var navParts = buildNav(parts);
      if (parts.length > 0) {
        fragment.appendChild(navParts.node);
      }
      parts.forEach(function (part) {
        fragment.appendChild(part.node);
      });
      fragment.appendChild(buildFootnote(view));

      app.textContent = "";
      app.appendChild(fragment);

      Object.keys(openTopics).forEach(function (topicNodeId) {
        var topicNode = document.getElementById(topicNodeId);
        if (topicNode) {
          setTopicExpanded(topicNode, true);
        }
      });
      restoreOpenDisclosures(openDisclosures);
      updateToggleAllLabel();

      watchSections(parts, navParts);
      if (!hasRendered) {
        countUpEdition(view.editionNumber);
      }
      revealBelowTheFold();
      setupReadingProgress();
      hasRendered = true;
    }

    /* ---------- Chargement des fichiers ---------- */

    function showStatus(title, message) {
      app.textContent = "";
      var status = createElement("div", "status");
      status.appendChild(createElement("p", "status-title", title));
      status.appendChild(createElement("p", "", message));
      app.appendChild(status);
    }

    function showEmpty() {
      hasRendered = false;
      showStatus(
        "📭 Aucun brief publié pour l'instant",
        "La prochaine édition arrive à 20h. Rouvre cette page à ce moment-là."
      );
    }

    function fetchDocument(path, signal) {
      return fetch(path, { cache: "no-store", signal: signal }).then(function (response) {
        if (response.status === 404) {
          return { missing: true, data: null };
        }
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json().then(function (data) {
          return { missing: false, data: data };
        });
      });
    }

    function handleDocuments(baseResult, updateResult) {
      if (baseResult.missing || !baseResult.data) {
        showEmpty();
        return;
      }
      var updateData = updateResult.missing ? null : updateResult.data;
      var view = buildView(baseResult.data, updateData);
      render(view);
      var overdue = view.generated && Date.now() - view.generated.getTime() > 14 * HOUR_IN_MS;
      staleNote.hidden = !overdue;
      staleNote.textContent = "Cette édition date de plus de 14 h. La prochaine parution est en retard.";
    }

    function handleLoadFailure() {
      if (hasRendered) {
        staleNote.textContent = "Actualisation impossible. La dernière édition chargée reste affichée.";
        staleNote.hidden = false;
        return;
      }
      showStatus(
        "Le brief ne se charge pas",
        "Les fichiers n'ont pas pu être récupérés. Vérifie ta connexion et recharge la page."
      );
    }

    function load() {
      if (isLoading) {
        return;
      }
      isLoading = true;

      var controller = new AbortController();
      var timer = setTimeout(function () {
        controller.abort();
      }, LOAD_TIMEOUT_MS);

      var baseRequest = fetchDocument(BASE_PATH, controller.signal);
      var updateRequest = fetchDocument(UPDATE_PATH, controller.signal);

      Promise.all([baseRequest, updateRequest])
        .then(function (results) {
          clearTimeout(timer);
          isLoading = false;
          lastLoadedAt = Date.now();
          staleNote.hidden = true;
          handleDocuments(results[0], results[1]);
        })
        .catch(function () {
          clearTimeout(timer);
          isLoading = false;
          handleLoadFailure();
        });
    }

    function refreshWhenVisible() {
      var isVisible = document.visibilityState === "visible";
      if (isVisible && Date.now() - lastLoadedAt >= REFRESH_AFTER_MS - 5000) {
        load();
      }
    }

    setInterval(refreshWhenVisible, REFRESH_AFTER_MS);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    load();
  })();
