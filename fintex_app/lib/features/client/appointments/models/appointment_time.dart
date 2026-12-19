import 'package:flutter/foundation.dart';
import '../../../../core/l10n/translations.dart';

/// Time zone the client wants to see times in. Germany = office time (from the server),
/// UAE = UTC+4 (no daylight saving).
enum AppointmentTimeZone { germany, uae }

class AppointmentTime {
  AppointmentTime._();

  /// Shared selection, so both screens show the same zone.
  static final ValueNotifier<AppointmentTimeZone> zone = ValueNotifier(AppointmentTimeZone.germany);

  static bool get isDe => Tr.currentLang == 'de';
  static String t(String en, String de) => isDe ? de : en;

  static String zoneLabel(AppointmentTimeZone z) {
    switch (z) {
      case AppointmentTimeZone.germany:
        return t('Germany', 'Deutschland');
      case AppointmentTimeZone.uae:
        return t('UAE (Dubai)', 'VAE (Dubai)');
    }
  }

  /// "2026-12-11 09:30" (Germany local, from the server) -> wall-clock DateTime (no zone).
  static DateTime? _parseBerlin(String raw) {
    final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})').firstMatch(raw.trim());
    if (m == null) return null;
    return DateTime(int.parse(m.group(1)!), int.parse(m.group(2)!), int.parse(m.group(3)!),
        int.parse(m.group(4)!), int.parse(m.group(5)!));
  }

  /// Wall-clock time in the selected zone.
  /// [berlin] = server label for Germany ("YYYY-MM-DD HH:MM"); [utcIso] = ISO UTC instant.
  static DateTime? local(String utcIso, {String berlin = ''}) {
    if (zone.value == AppointmentTimeZone.germany) {
      final b = _parseBerlin(berlin);
      if (b != null) return b;
    }
    final utc = DateTime.tryParse(utcIso)?.toUtc();
    if (utc == null) return null;
    if (zone.value == AppointmentTimeZone.uae) {
      final w = utc.add(const Duration(hours: 4));
      return DateTime(w.year, w.month, w.day, w.hour, w.minute);
    }
    // Germany without a server label: CET/CEST by EU rule (last Sunday of March / October, 01:00 UTC)
    final start = _lastSundayUtc(utc.year, 3);
    final end = _lastSundayUtc(utc.year, 10);
    final summer = !utc.isBefore(start) && utc.isBefore(end);
    final w = utc.add(Duration(hours: summer ? 2 : 1));
    return DateTime(w.year, w.month, w.day, w.hour, w.minute);
  }

  static DateTime _lastSundayUtc(int year, int month) {
    var d = DateTime.utc(year, month + 1, 1).subtract(const Duration(days: 1));
    while (d.weekday != DateTime.sunday) {
      d = d.subtract(const Duration(days: 1));
    }
    return DateTime.utc(d.year, d.month, d.day, 1);
  }

  static const _daysEn = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  static const _daysDe = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  static const _monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  static const _monthsDe = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  static String hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  /// "Friday 11 December"
  static String dayLabel(DateTime d) {
    final day = (isDe ? _daysDe : _daysEn)[d.weekday - 1];
    final month = (isDe ? _monthsDe : _monthsEn)[d.month - 1];
    return isDe ? '$day, ${d.day}. $month' : '$day ${d.day} $month';
  }

  /// "Fri 11 Dec 2026, 09:30"
  static String dateTimeLabel(DateTime d) {
    final day = (isDe ? _daysDe : _daysEn)[d.weekday - 1].substring(0, isDe ? 2 : 3);
    final month = (isDe ? _monthsDe : _monthsEn)[d.month - 1].substring(0, 3);
    return isDe ? '$day, ${d.day}. $month ${d.year}, ${hm(d)}' : '$day ${d.day} $month ${d.year}, ${hm(d)}';
  }

  static String typeLabel(String type) {
    switch (type) {
      case 'At the office':
        return t('At the office', 'Im Büro');
      case 'Video':
        return t('Video call', 'Videoanruf');
      case 'Phone':
        return t('Phone call', 'Telefonat');
      default:
        return t('Appointment', 'Termin');
    }
  }
}
