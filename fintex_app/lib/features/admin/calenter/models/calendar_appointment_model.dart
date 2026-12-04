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
    return [];
  }
}
