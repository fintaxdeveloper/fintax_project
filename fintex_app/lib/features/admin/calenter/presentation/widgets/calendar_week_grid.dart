import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/calendar_appointment_model.dart';

class CalendarWeekGrid extends StatefulWidget {
  final DateTime weekStart; // Monday
  final DateTime today;
  final List<CalendarAppointment> appointments;
  final bool isDe;
  final ValueChanged<CalendarAppointment> onAppointmentTap;

  const CalendarWeekGrid({
    super.key,
    required this.weekStart,
    required this.today,
    required this.appointments,
    required this.isDe,
    required this.onAppointmentTap,
  });

  @override
  State<CalendarWeekGrid> createState() => _CalendarWeekGridState();
}

class _CalendarWeekGridState extends State<CalendarWeekGrid> {
  late DateTime _selectedDate;

  static const int _startHour = 7;
  static const int _endHour = 19;
  static const double _hourHeight = 64.0;

  @override
  void initState() {
    super.initState();
    _selectedDate = _isInWeek(widget.today, widget.weekStart)
        ? widget.today
        : widget.weekStart;
  }

  @override
  void didUpdateWidget(covariant CalendarWeekGrid oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.weekStart != widget.weekStart) {
      _selectedDate = _isInWeek(widget.today, widget.weekStart)
          ? widget.today
          : widget.weekStart;
    }
  }

  bool _isInWeek(DateTime d, DateTime start) {
    final end = start.add(const Duration(days: 6));
    final dOnly = DateTime(d.year, d.month, d.day);
    final sOnly = DateTime(start.year, start.month, start.day);
    final eOnly = DateTime(end.year, end.month, end.day);
    return !dOnly.isBefore(sOnly) && !dOnly.isAfter(eOnly);
  }

  bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;

  String _memberName(String id) {
    for (final m in CalendarSeedData.members) {
      if (m.id == id) return m.name;
    }
    return id;
  }

  @override
  Widget build(BuildContext context) {
    final days = List.generate(7, (i) => widget.weekStart.add(Duration(days: i)));
    final dayNames = widget.isDe
        ? const ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
        : const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    final selectedEvents = widget.appointments
        .where((a) => _sameDay(a.date, _selectedDate))
        .toList()
      ..sort((a, b) => (a.startHour * 60 + a.startMinute)
          .compareTo(b.startHour * 60 + b.startMinute));

    final totalHours = _endHour - _startHour + 1;
    final gridHeight = totalHours * _hourHeight;
    final isSelectedToday = _sameDay(_selectedDate, widget.today);

    return Column(
      children: [
        // 1. Fixed 7-Day Mobile Strip (Fits 100% screen width, NO horizontal scroll)
        Container(
          margin: const EdgeInsets.fromLTRB(14, 12, 14, 8),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
            boxShadow: const [
              BoxShadow(color: Color(0x080A4B4E), blurRadius: 10, offset: Offset(0, 3)),
            ],
          ),
          child: Row(
            children: List.generate(7, (i) {
              final d = days[i];
              final isSelected = _sameDay(d, _selectedDate);
              final isToday = _sameDay(d, widget.today);
              final dayApts = widget.appointments.where((a) => _sameDay(a.date, d)).toList();

              return Expanded(
                child: GestureDetector(
                  onTap: () => setState(() => _selectedDate = d),
                  behavior: HitTestBehavior.opaque,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    decoration: BoxDecoration(
                      color: isSelected
                          ? AppColors.primary
                          : isToday
                              ? AppColors.primaryLight
                              : Colors.transparent,
                      borderRadius: BorderRadius.circular(13),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          dayNames[i],
                          style: TextStyle(
                            color: isSelected
                                ? Colors.white70
                                : isToday
                                    ? AppColors.primary
                                    : AppColors.textTertiary,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${d.day}',
                          style: TextStyle(
                            color: isSelected
                                ? Colors.white
                                : isToday
                                    ? AppColors.primary
                                    : AppColors.textPrimary,
                            fontSize: 14.5,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: 4),
                        SizedBox(
                          height: 6,
                          child: dayApts.isEmpty
                              ? const SizedBox.shrink()
                              : Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: dayApts
                                      .take(3)
                                      .map(
                                        (a) => Container(
                                          margin: const EdgeInsets.symmetric(horizontal: 1),
                                          width: 5,
                                          height: 5,
                                          decoration: BoxDecoration(
                                            color: isSelected ? Colors.white : a.color,
                                            shape: BoxShape.circle,
                                          ),
                                        ),
                                      )
                                      .toList(),
                                ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
          ),
        ),

        // 2. Fixed-Width Daily Timeline for Selected Day
        Expanded(
          child: Container(
            margin: const EdgeInsets.fromLTRB(14, 4, 14, 95),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
              boxShadow: const [
                BoxShadow(color: Color(0x080A4B4E), blurRadius: 12, offset: Offset(0, 4)),
              ],
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Column(
                children: [
                  // Selected Day Subheader
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    decoration: const BoxDecoration(
                      color: Color(0xFFF8FAFC),
                      border: Border(bottom: BorderSide(color: AppColors.borderLight)),
                    ),
                    child: Row(
                      children: [
                        Text(
                          '${dayNames[_selectedDate.weekday - 1]}, ${_selectedDate.day.toString().padLeft(2, '0')}/${_selectedDate.month.toString().padLeft(2, '0')}/${_selectedDate.year}',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        if (isSelectedToday) ...[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: const Color(0xFF10B981).withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              widget.isDe ? 'Heute' : 'Today',
                              style: const TextStyle(
                                color: Color(0xFF059669),
                                fontSize: 10.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                        const Spacer(),
                        Text(
                          widget.isDe
                              ? '${selectedEvents.length} Termine'
                              : '${selectedEvents.length} events',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),

                  // Vertical Scrollable Timeline (07:00 - 19:00)
                  Expanded(
                    child: SingleChildScrollView(
                      physics: const BouncingScrollPhysics(),
                      child: SizedBox(
                        height: gridHeight,
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Hour Labels
                            SizedBox(
                              width: 56,
                              child: Column(
                                children: List.generate(totalHours, (i) {
                                  final hour = _startHour + i;
                                  return Container(
                                    height: _hourHeight,
                                    alignment: Alignment.topRight,
                                    padding: const EdgeInsets.only(right: 10, top: 6),
                                    child: Text(
                                      '${hour.toString().padLeft(2, '0')}:00',
                                      style: const TextStyle(
                                        color: AppColors.textTertiary,
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  );
                                }),
                              ),
                            ),

                            // Full-width Event Canvas
                            Expanded(
                              child: LayoutBuilder(
                                builder: (context, constraints) {
                                  return Stack(
                                    children: [
                                      // Hour divider lines
                                      Column(
                                        children: List.generate(
                                          totalHours,
                                          (_) => Container(
                                            height: _hourHeight,
                                            decoration: const BoxDecoration(
                                              border: Border(
                                                left: BorderSide(color: AppColors.borderLight),
                                                bottom: BorderSide(color: AppColors.borderLight),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),

                                      // Live current time indicator on Today
                                      if (isSelectedToday)
                                        Positioned(
                                          top: (10.5 - _startHour) * _hourHeight,
                                          left: 0,
                                          right: 0,
                                          child: Row(
                                            children: [
                                              Container(
                                                width: 8,
                                                height: 8,
                                                decoration: const BoxDecoration(
                                                  color: Color(0xFF10B981),
                                                  shape: BoxShape.circle,
                                                ),
                                              ),
                                              Expanded(
                                                child: Container(
                                                  height: 1.5,
                                                  color: const Color(0xFF10B981),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),

                                      // Appointments for the selected day
                                      ..._buildSelectedDayEvents(selectedEvents, constraints.maxWidth),
                                    ],
                                  );
                                },
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  List<Widget> _buildSelectedDayEvents(List<CalendarAppointment> dayEvents, double canvasWidth) {
    return List.generate(dayEvents.length, (i) {
      final apt = dayEvents[i];
      final sameSlot = dayEvents.where((e) => e.startHour == apt.startHour).toList();
      final slotIndex = sameSlot.indexOf(apt);
      final slotCount = sameSlot.length;

      final topOffset = ((apt.startHour - _startHour) + (apt.startMinute / 60.0)) * _hourHeight;
      final height = (apt.durationMinutes / 60.0) * _hourHeight;
      final colWidth = (canvasWidth - 16) / slotCount;
      final leftOffset = 8.0 + (slotIndex * colWidth);

      return Positioned(
        top: topOffset.clamp(0.0, 2000.0) + 2,
        left: leftOffset,
        width: colWidth - (slotCount > 1 ? 4 : 0),
        height: (height < 44 ? 44 : height) - 4,
        child: GestureDetector(
          onTap: () => widget.onAppointmentTap(apt),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [apt.color, apt.color.withValues(alpha: 0.88)],
              ),
              borderRadius: BorderRadius.circular(12),
              boxShadow: [
                BoxShadow(
                  color: apt.color.withValues(alpha: 0.24),
                  blurRadius: 6,
                  offset: const Offset(0, 2),
                ),
              ],
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        apt.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${apt.timeLabel} • ${apt.durationMinutes} min • ${_memberName(apt.memberId)}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.88),
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.chevron_right_rounded,
                  color: Colors.white70,
                  size: 18,
                ),
              ],
            ),
          ),
        ),
      );
    });
  }
}
