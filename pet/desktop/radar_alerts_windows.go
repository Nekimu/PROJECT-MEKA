//go:build windows

package main

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
)

var (
	radarWrappedURLRe  = regexp.MustCompile(`(?i)\(\s*(?:https?://|file:///|www\.)\S+|\[\s*(?:https?://|file:///|www\.)\S+`)
	radarTextURLRe     = regexp.MustCompile(`(?i)(?:https?://|file:///|www\.)\S+`)
	radarMultiSpaceRe  = regexp.MustCompile(`\s+`)
	radarEmptyParensRe = regexp.MustCompile(`\(\s*\)|\[\s*\]`)
	radarDupSepRe      = regexp.MustCompile(`\s*[·|]\s*(?:[·|]\s*)+`)
	radarColonSepRe    = regexp.MustCompile(`\s*[:\-–—]\s*([·|])`)
	radarLeadingSepRe  = regexp.MustCompile(`^[\s·|\-–—:,;()\[\]]+`)
	radarTrailingSepRe = regexp.MustCompile(`[\s·|\-–—:,;(\[]+$`)
)

// stripRadarTextURLs removes all URLs (http/https/file/www) and cleans dangling separators.
func stripRadarTextURLs(s string) string {
	out := strings.TrimSpace(s)
	if out == "" {
		return ""
	}
	out = radarWrappedURLRe.ReplaceAllString(out, " ")
	out = radarTextURLRe.ReplaceAllString(out, " ")
	out = radarEmptyParensRe.ReplaceAllString(out, " ")
	out = radarMultiSpaceRe.ReplaceAllString(out, " ")
	out = radarColonSepRe.ReplaceAllString(out, " $1")
	out = radarDupSepRe.ReplaceAllString(out, " · ")
	out = radarLeadingSepRe.ReplaceAllString(out, "")
	out = radarTrailingSepRe.ReplaceAllString(out, "")
	return strings.TrimSpace(out)
}

// formatRadarNotificationSummary formats a link-free notification summary containing Date + Time + Summary (capped at 1200 runes).
const radarNotificationSummaryMaxRunes = 1200

func formatRadarNotificationSummary(item RadarItem, prefix string) string {
	cleanPrefix := stripRadarTextURLs(prefix)
	datePart := stripRadarTextURLs(item.FechaTexto)
	if datePart == "" {
		fi := strings.TrimSpace(item.FechaInicio)
		ff := strings.TrimSpace(item.FechaFin)
		if fi != "" && ff != "" && ff != fi {
			datePart = fi + " – " + ff
		} else if fi != "" {
			datePart = fi
		}
	}
	timePart := stripRadarTextURLs(item.Hora)
	resumen := stripRadarTextURLs(item.Resumen)
	if resumen == "" {
		resumen = stripRadarTextURLs(item.DisponibilidadMX)
	}

	var parts []string
	if cleanPrefix != "" {
		parts = append(parts, cleanPrefix)
	}
	if datePart != "" && !strings.EqualFold(datePart, cleanPrefix) {
		parts = append(parts, datePart)
	}
	if timePart != "" {
		parts = append(parts, timePart)
	}
	if resumen != "" {
		parts = append(parts, resumen)
	}
	return radarTruncateRunes(strings.Join(parts, " · "), radarNotificationSummaryMaxRunes)
}

func inferRadarPayloadKind(badge string) string {
	switch strings.ToUpper(strings.TrimSpace(badge)) {
	case "NUEVO":
		return "new"
	case "HOY":
		return "today"
	case "ÚLTIMO DÍA", "ULTIMO DIA", "SE VA PRONTO":
		return "ending_soon"
	case "MAÑANA", "PRÓXIMO", "PROXIMO":
		return "upcoming"
	default:
		return ""
	}
}

func isRadarItemExpired(item RadarItem, todayStr string) bool {
	if todayStr == "" {
		todayStr = time.Now().Format("2006-01-02")
	}
	switch strings.ToUpper(strings.TrimSpace(item.Estado)) {
	case "FINALIZADO", "TERMINADO", "PASADO", "CANCELADO", "EXPIRADO", "ARCHIVADO":
		return true
	}
	fi := strings.TrimSpace(item.FechaInicio)
	ff := strings.TrimSpace(item.FechaFin)
	if ff != "" {
		return ff < todayStr
	}
	if fi != "" && fi < todayStr {
		return true
	}
	return false
}

func isRadarAlertExpired(alert RadarAlertPayload, todayStr string) bool {
	if todayStr == "" {
		todayStr = time.Now().Format("2006-01-02")
	}
	endDate := strings.TrimSpace(alert.EndDate)
	startDate := strings.TrimSpace(alert.StartDate)
	if endDate != "" {
		return endDate < todayStr
	}
	if startDate != "" && startDate < todayStr {
		return true
	}
	return false
}

func (e *RadarEngine) recordSessionNewAlertLocked(alert RadarAlertPayload) {
	if e == nil || strings.TrimSpace(alert.ID) == "" && strings.TrimSpace(alert.Title) == "" {
		return
	}
	filtered := make([]RadarAlertPayload, 0, len(e.sessionNewAlerts)+1)
	filtered = append(filtered, alert)
	for _, existing := range e.sessionNewAlerts {
		if alert.ID != "" && strings.EqualFold(existing.ID, alert.ID) {
			continue
		}
		if alert.ID == "" && strings.EqualFold(existing.Title, alert.Title) {
			continue
		}
		filtered = append(filtered, existing)
		if len(filtered) >= 10 {
			break
		}
	}
	e.sessionNewAlerts = filtered
}

func buildRadarItemPayload(radarDir string, data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayloadWithKind(radarDir, data, item, badge, inferRadarPayloadKind(badge), rawSummary)
}

func buildRadarItemPayloadWithKind(radarDir string, data *RadarData, item RadarItem, badge, kind, rawSummary string) RadarAlertPayload {
	catKey := strings.TrimSpace(item.Categoria)
	catLabel := catKey
	catColor := radarDefaultAccentColor
	if data != nil && data.Categories != nil {
		if cat, ok := data.Categories[item.Categoria]; ok {
			if cat.Label != "" {
				catLabel = cat.Label
			}
			if cat.Color != "" {
				catColor = cat.Color
			}
		}
	}

	summary := stripRadarTextURLs(rawSummary)
	if summary == "" {
		summary = stripRadarTextURLs(item.DisponibilidadMX)
	}
	summary = radarTruncateRunes(summary, radarNotificationSummaryMaxRunes)

	return RadarAlertPayload{
		ID:          item.ID,
		App:         radarAppName,
		Source:      strings.TrimSpace(item.Fuente),
		Franchise:   strings.TrimSpace(item.Franquicia),
		Category:    catLabel,
		CategoryKey: catKey,
		Tags:        radarCleanTags(item.Etiquetas),
		Title:       stripRadarTextURLs(item.Titulo),
		Summary:     summary,
		Badge:       badge,
		Kind:        kind,
		StartDate:   strings.TrimSpace(item.FechaInicio),
		EndDate:     strings.TrimSpace(item.FechaFin),
		EventTime:   strings.TrimSpace(item.Hora),
		Color:       catColor,
		URL:         "",
	}
}

func (e *RadarEngine) buildItemAlert(data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayload(e.radarDir, data, item, badge, rawSummary)
}

func (e *RadarEngine) buildItemAlertWithKind(data *RadarData, item RadarItem, badge, kind, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayloadWithKind(e.radarDir, data, item, badge, kind, rawSummary)
}

func radarItemDedupKey(item RadarItem) string {
	if id := strings.ToLower(strings.TrimSpace(item.ID)); id != "" {
		return "id:" + id
	}
	if title := strings.ToLower(strings.TrimSpace(item.Titulo)); title != "" {
		return "t:" + title
	}
	return ""
}

func radarPayloadDedupKey(p RadarAlertPayload) string {
	if id := strings.ToLower(strings.TrimSpace(p.ID)); id != "" {
		return "id:" + id
	}
	if title := strings.ToLower(strings.TrimSpace(p.Title)); title != "" {
		return "t:" + title
	}
	return ""
}

// buildRadarRecentAlerts selects up to maxItems Radar payloads for session startup without
// flooding or reviving expired items: HOY -> Se van pronto (<= +2d) -> Próximos (<= +3d).
func buildRadarRecentAlerts(radarDir string, data *RadarData, now time.Time, maxItems int) []RadarAlertPayload {
	return buildRadarRecentAlertsWithSession(radarDir, data, now, maxItems, nil)
}

// buildRadarRecentAlertsWithSession prioritizes live session NUEVO alerts alongside HOY,
// ending-soon (<= 2d), and imminent upcoming (<= 3d) non-expired Radar items.
func buildRadarRecentAlertsWithSession(radarDir string, data *RadarData, now time.Time, maxItems int, sessionNew []RadarAlertPayload) []RadarAlertPayload {
	if maxItems <= 0 {
		maxItems = radarMaxRecentAlerts
	}
	if now.IsZero() {
		now = time.Now()
	}

	todayStr := now.Format("2006-01-02")
	tomorrowStr := now.AddDate(0, 0, 1).Format("2006-01-02")
	endingSoonLimit := now.AddDate(0, 0, 2).Format("2006-01-02")
	upcomingLimit := now.AddDate(0, 0, 3).Format("2006-01-02")

	out := make([]RadarAlertPayload, 0, maxItems)
	seen := make(map[string]bool, maxItems*2)

	addPayload := func(p RadarAlertPayload) {
		if len(out) >= maxItems {
			return
		}
		key := radarPayloadDedupKey(p)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, p)
	}

	// 1. Live session NUEVO alerts added during the current session (still valid/unexpired)
	for _, s := range sessionNew {
		if len(out) >= maxItems {
			break
		}
		if isRadarAlertExpired(s, todayStr) {
			continue
		}
		if strings.HasPrefix(s.ID, "radar-batch-") && s.ID != "radar-batch-"+todayStr {
			continue
		}
		addPayload(s)
	}

	if data == nil {
		return out
	}

	addItem := func(item RadarItem, badge, kind, summary string) {
		if len(out) >= maxItems {
			return
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, buildRadarItemPayloadWithKind(radarDir, data, item, badge, kind, summary))
	}

	all := make([]RadarItem, 0, len(data.Roadmap)+len(data.Activos))
	all = append(all, data.Roadmap...)
	all = append(all, data.Activos...)

	// 2. Today's items (HOY)
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		if fi == todayStr || strings.EqualFold(strings.TrimSpace(item.Estado), "HOY") {
			addItem(item, "HOY", "today", formatRadarNotificationSummary(item, ""))
		}
	}

	// 3. Ending soon (currently active with FechaFin in [today, today+2d])
	var endingSoon []RadarItem
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		ff := strings.TrimSpace(item.FechaFin)
		if ff != "" && ff >= todayStr && ff <= endingSoonLimit && (fi == "" || fi <= todayStr) {
			endingSoon = append(endingSoon, item)
		}
	}
	sort.SliceStable(endingSoon, func(i, j int) bool {
		return strings.TrimSpace(endingSoon[i].FechaFin) < strings.TrimSpace(endingSoon[j].FechaFin)
	})
	for _, item := range endingSoon {
		ff := strings.TrimSpace(item.FechaFin)
		badge := "SE VA PRONTO"
		prefix := "Termina pronto"
		if ff == todayStr {
			badge = "ÚLTIMO DÍA"
			prefix = "Último día hoy"
		}
		addItem(item, badge, "ending_soon", formatRadarNotificationSummary(item, prefix))
	}

	// 4. Imminent upcoming items (tomorrow through +3 days, soonest first)
	var upcoming []RadarItem
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		if fi > todayStr && fi <= upcomingLimit {
			upcoming = append(upcoming, item)
		}
	}
	sort.SliceStable(upcoming, func(i, j int) bool {
		return strings.TrimSpace(upcoming[i].FechaInicio) < strings.TrimSpace(upcoming[j].FechaInicio)
	})
	for _, item := range upcoming {
		fi := strings.TrimSpace(item.FechaInicio)
		if fi == tomorrowStr {
			addItem(item, "MAÑANA", "upcoming", formatRadarNotificationSummary(item, "Mañana"))
		} else {
			addItem(item, "PRÓXIMO", "upcoming", formatRadarNotificationSummary(item, ""))
		}
	}

	return out
}

func (e *RadarEngine) buildBatchNuevoAlert(items []RadarItem, todayStr string) RadarAlertPayload {
	titles := make([]string, 0, 3)
	for i, it := range items {
		if i >= 3 {
			break
		}
		if cleanTitle := stripRadarTextURLs(it.Titulo); cleanTitle != "" {
			titles = append(titles, cleanTitle)
		}
	}
	summary := strings.Join(titles, " · ")
	if len(items) > 3 {
		summary = fmt.Sprintf("%s · y %d más", summary, len(items)-3)
	}
	return RadarAlertPayload{
		ID:          "radar-batch-" + todayStr,
		App:         radarAppName,
		Category:    radarAppName,
		CategoryKey: "radar_novedades",
		Title:       fmt.Sprintf("%d nuevas novedades en tu Radar", len(items)),
		Summary:     radarTruncateRunes(stripRadarTextURLs(summary), radarNotificationSummaryMaxRunes),
		Badge:       "NUEVO",
		Kind:        "new",
		Color:       radarDefaultAccentColor,
		URL:         "",
	}
}
