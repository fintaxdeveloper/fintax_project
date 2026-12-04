import 'package:flutter/material.dart';

enum CalendarScope { team, personal }

enum CalendarViewMode { week, month, list }

class CalendarTeamMember {
  final String id;
  final String name;
  final String location;
  final Color color;

  const CalendarTeamMember({
    required this.id,
    required this.name,
    required this.location,
    required this.color,
  });

  String get displayWithLocation => '$name ($location)';
}

class CalendarAppointment {
  final String id;
  final String title;
  final DateTime date;
  final int startHour;
  final int startMinute;
  final int durationMinutes;
  final String memberId;
  final Color color;
  final bool isBusy;

  const CalendarAppointment({
    required this.id,
    required this.title,
    required this.date,
    required this.startHour,
    required this.startMinute,
    required this.durationMinutes,
    required this.memberId,
    required this.color,
    this.isBusy = false,
  });

  String get timeLabel {
    final hh = startHour.toString().padLeft(2, '0');
    final mm = startMinute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }
}

class CalendarSeedData {
  static const List<CalendarTeamMember> members = [
    CalendarTeamMember(
      id: 'niazi',
      name: 'M. Niazi',
      location: 'Hanau',
      color: Color(0xFF3B82F6),
    ),
    CalendarTeamMember(
      id: 'mustafa',
      name: 'Mustafa',
      location: 'Hanau',
      color: Color(0xFF10B981),
    ),
    CalendarTeamMember(
      id: 'dubai',
      name: 'Team Dubai',
      location: 'Dubai',
      color: Color(0xFFD97706),
    ),
  ];

  static List<CalendarAppointment> initialAppointments() {
    // Week: Mon 30/11/2026 - Sun 06/12/2026 (matches reference screenshots)
    return [
      CalendarAppointment(
        id: 'apt_1',
        title: 'Team meeting',
        date: DateTime(2026, 11, 30),
        startHour: 9,
        startMinute: 0,
        durationMinutes: 60,
        memberId: 'mustafa',
        color: const Color(0xFF3B82F6),
      ),
      CalendarAppointment(
        id: 'apt_2',
        title: '750 · Annual review',
        date: DateTime(2026, 12, 1),
        startHour: 10,
        startMinute: 0,
        durationMinutes: 60,
        memberId: 'niazi',
        color: const Color(0xFF3B82F6),
      ),
      CalendarAppointment(
        id: 'apt_3',
        title: '751 · Clarify VAT',
        date: DateTime(2026, 12, 1),
        startHour: 10,
        startMinute: 0,
        durationMinutes: 40,
        memberId: 'dubai',
        color: const Color(0xFFC2640A),
      ),
      CalendarAppointment(
        id: 'apt_4',
        title: 'Busy',
        date: DateTime(2026, 12, 2),
        startHour: 11,
        startMinute: 0,
        durationMinutes: 60,
        memberId: 'niazi',
        color: const Color(0xFF94A3B8),
        isBusy: true,
      ),
      CalendarAppointment(
        id: 'apt_5',
        title: '753 · Call back',
        date: DateTime(2026, 12, 2),
        startHour: 15,
        startMinute: 0,
        durationMinutes: 30,
        memberId: 'mustafa',
        color: const Color(0xFF10B981),
      ),
      CalendarAppointment(
        id: 'apt_6',
        title: 'GmbH formation – first meeting (UAE)',
        date: DateTime(2026, 12, 3),
        startHour: 14,
        startMinute: 0,
        durationMinutes: 60,
        memberId: 'niazi',
        color: const Color(0xFF3B82F6),
      ),
      CalendarAppointment(
        id: 'apt_7',
        title: '752 · Receipt handover Bau & Fassade',
        date: DateTime(2026, 12, 4),
        startHour: 9,
        startMinute: 30,
        durationMinutes: 60,
        memberId: 'mustafa',
        color: const Color(0xFF10B981),
      ),
    ];
  }
}
