import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/calendar_appointment_model.dart';

class AddAppointmentSheet extends StatefulWidget {
  final DateTime initialDate;
  final List<CalendarTeamMember> members;
  final CalendarTeamMember defaultMember;
  final bool isDe;

  const AddAppointmentSheet({
    super.key,
    required this.initialDate,
    required this.members,
    required this.defaultMember,
    required this.isDe,
  });

  @override
  State<AddAppointmentSheet> createState() => _AddAppointmentSheetState();
}

class _AddAppointmentSheetState extends State<AddAppointmentSheet> {
  final _titleController = TextEditingController();
  late CalendarTeamMember _selectedMember;
  late DateTime _selectedDate;
  int _selectedHour = 10;
  int _duration = 60;

  @override
  void initState() {
    super.initState();
    _selectedMember = widget.defaultMember;
    _selectedDate = widget.initialDate;
  }

  @override
  void dispose() {
    _titleController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;

    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      padding: EdgeInsets.fromLTRB(
        20,
        12,
        20,
        MediaQuery.of(context).viewInsets.bottom + 20,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Drag handle indicator
          Center(
            child: Container(
              width: 36,
              height: 4,
              decoration: BoxDecoration(
                color: AppColors.borderStrong.withValues(alpha: 0.5),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFF10B981).withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(Icons.add_task_rounded, color: Color(0xFF10B981), size: 20),
              ),
              const SizedBox(width: 12),
              Text(
                isDe ? 'Neuer Termin' : 'New Appointment',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          // Title input
          TextField(
            controller: _titleController,
            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
            decoration: InputDecoration(
              labelText: isDe ? 'Titel / Mandant' : 'Title / Client',
              hintText: isDe ? 'z.B. 754 · Jahresabschluss' : 'e.g. 754 · Annual Review',
              filled: true,
              fillColor: AppColors.background,
              contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: AppColors.borderLight),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: AppColors.borderLight),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
              ),
            ),
          ),
          const SizedBox(height: 14),

          // Team member selector
          Text(
            isDe ? 'Zugewiesen an' : 'Assign To',
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: widget.members.map((m) {
                final active = m.id == _selectedMember.id;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(color: m.color, shape: BoxShape.circle),
                        ),
                        const SizedBox(width: 6),
                        Text(m.name),
                      ],
                    ),
                    selected: active,
                    selectedColor: m.color.withValues(alpha: 0.16),
                    backgroundColor: AppColors.background,
                    side: BorderSide(color: active ? m.color : AppColors.borderLight),
                    labelStyle: TextStyle(
                      color: active ? m.color : AppColors.textSecondary,
                      fontWeight: active ? FontWeight.w800 : FontWeight.w600,
                    ),
                    onSelected: (_) => setState(() => _selectedMember = m),
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 14),

          // Date & Hour row
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    final picked = await showDatePicker(
                      context: context,
                      initialDate: _selectedDate,
                      firstDate: DateTime(2025),
                      lastDate: DateTime(2028),
                    );
                    if (picked != null) setState(() => _selectedDate = picked);
                  },
                  icon: const Icon(Icons.calendar_today_rounded, size: 16, color: AppColors.primary),
                  label: Text(
                    '${_selectedDate.day.toString().padLeft(2, '0')}/${_selectedDate.month.toString().padLeft(2, '0')}/${_selectedDate.year}',
                    style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                  ),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    side: const BorderSide(color: AppColors.borderLight),
                    backgroundColor: AppColors.background,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: DropdownButtonFormField<int>(
                  initialValue: _selectedHour,
                  decoration: InputDecoration(
                    labelText: isDe ? 'Uhrzeit' : 'Time',
                    filled: true,
                    fillColor: AppColors.background,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: const BorderSide(color: AppColors.borderLight),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: const BorderSide(color: AppColors.borderLight),
                    ),
                  ),
                  items: List.generate(12, (i) => 7 + i)
                      .map(
                        (h) => DropdownMenuItem(
                          value: h,
                          child: Text(
                            '${h.toString().padLeft(2, '0')}:00',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedHour = v);
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Duration chips
          Text(
            isDe ? 'Dauer' : 'Duration',
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Row(
            children: [30, 60, 90].map((mins) {
              final active = _duration == mins;
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text('$mins min'),
                  selected: active,
                  selectedColor: AppColors.primaryLight,
                  backgroundColor: AppColors.background,
                  side: BorderSide(color: active ? AppColors.primary : AppColors.borderLight),
                  labelStyle: TextStyle(
                    color: active ? AppColors.primary : AppColors.textSecondary,
                    fontWeight: active ? FontWeight.w800 : FontWeight.w600,
                  ),
                  onSelected: (_) => setState(() => _duration = mins),
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 18),

          // Save Button
          Container(
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF10B981), Color(0xFF059669)],
              ),
              borderRadius: BorderRadius.circular(16),
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF10B981).withValues(alpha: 0.3),
                  blurRadius: 10,
                  offset: const Offset(0, 4),
                ),
              ],
            ),
            child: ElevatedButton(
              onPressed: () {
                final title = _titleController.text.trim();
                if (title.isEmpty) return;
                Navigator.pop(
                  context,
                  CalendarAppointment(
                    id: 'apt_${DateTime.now().millisecondsSinceEpoch}',
                    title: title,
                    date: _selectedDate,
                    startHour: _selectedHour,
                    startMinute: 0,
                    durationMinutes: _duration,
                    memberId: _selectedMember.id,
                    color: _selectedMember.color,
                  ),
                );
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.transparent,
                shadowColor: Colors.transparent,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              child: Text(
                isDe ? 'Termin speichern' : 'Save Appointment',
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
