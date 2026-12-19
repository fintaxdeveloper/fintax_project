import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/appointment_time.dart';
import 'appointments_screen.dart' show AppointmentTimeZoneSelector;

/// Client: book an appointment – topic, way of meeting, free time, optional message.
/// Creates a request; FinTax confirms it in the admin calendar.
class BookAppointmentScreen extends StatefulWidget {
  final UserModel user;
  const BookAppointmentScreen({super.key, required this.user});

  @override
  State<BookAppointmentScreen> createState() => _BookAppointmentScreenState();
}

class _Option {
  final String key;
  final String en;
  final String de;
  final String emoji;
  const _Option(this.key, this.en, this.de, [this.emoji = '']);
  String get label => AppointmentTime.t(en, de);
}

const _topics = <_Option>[
  _Option('payroll', 'Payroll', 'Lohnabrechnung'),
  _Option('bookkeeping', 'Bookkeeping', 'Buchhaltung'),
  _Option('tax', 'Tax return / assessment', 'Steuererklärung / Bescheid'),
  _Option('formation', 'Company formation', 'Firmengründung'),
  _Option('other', 'Other', 'Sonstiges'),
];

const _meetingTypes = <_Option>[
  _Option('office', 'At the Hanau office', 'Im Büro Hanau', '🏢'),
  _Option('video', 'Video call', 'Videoanruf', '🎥'),
  _Option('phone', 'Phone call', 'Telefonat', '📞'),
];

class _Slot {
  final String startUtc;
  final DateTime local;
  const _Slot(this.startUtc, this.local);
}

class _BookAppointmentScreenState extends State<BookAppointmentScreen> {
  String? _topic;
  String? _meeting;
  String? _slotUtc;
  final _messageCtrl = TextEditingController();

  bool _loadingSlots = true;
  bool _slotsFailed = false;
  List<Map<String, dynamic>> _rawSlots = [];
  bool _submitting = false;

  String t(String en, String de) => AppointmentTime.t(en, de);

  @override
  void initState() {
    super.initState();
    _loadSlots();
  }

  @override
  void dispose() {
    _messageCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSlots() async {
    setState(() {
      _loadingSlots = true;
      _slotsFailed = false;
    });
    final days = await ApiService.fetchAppointmentSlots(clientId: widget.user.id);
    if (!mounted) return;
    final flat = <Map<String, dynamic>>[];
    for (final d in days ?? const <Map<String, dynamic>>[]) {
      final date = '${d['date'] ?? ''}';
      if (d['slots'] is List) {
        for (final s in (d['slots'] as List).whereType<Map>()) {
          flat.add({...Map<String, dynamic>.from(s), 'date': date});
        }
      }
    }
    setState(() {
      _loadingSlots = false;
      _slotsFailed = days == null;
      _rawSlots = flat;
      if (_slotUtc != null && !flat.any((s) => s['start_utc'] == _slotUtc)) _slotUtc = null;
    });
  }

  /// Free times grouped by day in the selected time zone.
  List<MapEntry<DateTime, List<_Slot>>> _groupedSlots() {
    final map = <DateTime, List<_Slot>>{};
    for (final s in _rawSlots) {
      final utc = '${s['start_utc'] ?? ''}';
      final local = AppointmentTime.local(utc, berlin: '${s['date'] ?? ''} ${s['time_berlin'] ?? ''}');
      if (local == null) continue;
      final day = DateTime(local.year, local.month, local.day);
      map.putIfAbsent(day, () => []).add(_Slot(utc, local));
    }
    final entries = map.entries.toList()..sort((a, b) => a.key.compareTo(b.key));
    for (final e in entries) {
      e.value.sort((a, b) => a.local.compareTo(b.local));
    }
    return entries;
  }

  Future<void> _submit() async {
    if (_topic == null || _meeting == null || _slotUtc == null) {
      AppSnackbar.error(context, t('Please fill in all fields marked with *.', 'Bitte alle Felder mit * ausfüllen.'));
      return;
    }
    final topicLabel = _topics.firstWhere((o) => o.key == _topic).en;
    setState(() => _submitting = true);
    final err = await ApiService.bookAppointment(
      clientId: widget.user.id,
      topic: topicLabel,
      meetingType: _meeting!,
      startUtc: _slotUtc!,
      message: _messageCtrl.text.trim(),
    );
    if (!mounted) return;
    setState(() => _submitting = false);
    if (err == null) {
      AppSnackbar.success(
          context, t('Appointment requested – FinTax will confirm shortly.', 'Termin angefragt – FinTax bestätigt in Kürze.'));
      Navigator.pop(context, true);
    } else {
      AppSnackbar.error(context, err);
      _loadSlots(); // the time may have been taken in the meantime
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<AppointmentTimeZone>(
      valueListenable: AppointmentTime.zone,
      builder: (context, _, __) => Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          backgroundColor: AppColors.surface,
          foregroundColor: AppColors.textPrimary,
          elevation: 0,
          title: Text(t('Book an appointment', 'Termin buchen'), style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
          children: [
            _label(t('What is it about?', 'Worum geht es?'), required: true),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: _topics
                  .map((o) => _chip(o.label, _topic == o.key, () => setState(() => _topic = o.key)))
                  .toList(),
            ),
            const SizedBox(height: 22),
            _label(t('How would you like to meet?', 'Wie möchten Sie sich treffen?'), required: true),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: _meetingTypes
                  .map((o) => _chip('${o.emoji} ${o.label}', _meeting == o.key, () => setState(() => _meeting = o.key)))
                  .toList(),
            ),
            const SizedBox(height: 22),
            _label(t('Available times', 'Freie Zeiten'), required: true),
            _buildSlots(),
            const SizedBox(height: 22),
            _label(t('Message to FinTax (optional)', 'Nachricht an FinTax (optional)')),
            TextField(
              controller: _messageCtrl,
              maxLines: 4,
              maxLength: 2000,
              decoration: InputDecoration(
                hintText: t('E.g. what you would like to discuss…', 'Z. B. was Sie besprechen möchten…'),
                filled: true,
                fillColor: AppColors.surface,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: AppColors.border),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: AppColors.border),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                ),
              ),
            ),
            const SizedBox(height: 8),
            const AppointmentTimeZoneSelector(),
            const SizedBox(height: 18),
            SizedBox(
              height: 52,
              child: ElevatedButton(
                onPressed: _submitting ? null : _submit,
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                child: _submitting
                    ? const SizedBox(
                        width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                    : Text(t('Request appointment', 'Termin anfragen'),
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              t('FinTax will confirm your appointment shortly.', 'FinTax bestätigt Ihren Termin in Kürze.'),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.textTertiary, fontSize: 12),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSlots() {
    if (_loadingSlots) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 20),
        child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
      );
    }
    final groups = _groupedSlots();
    if (groups.isEmpty) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: _slotsFailed ? AppColors.redBox : AppColors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.border),
        ),
        child: Row(children: [
          Expanded(
            child: Text(
              _slotsFailed
                  ? t('Free times could not be loaded.', 'Freie Zeiten konnten nicht geladen werden.')
                  : t('No free times at the moment. Please send us a message.',
                      'Zurzeit keine freien Zeiten. Bitte schreiben Sie uns.'),
              style: TextStyle(color: _slotsFailed ? AppColors.redText : AppColors.textSecondary, fontSize: 13),
            ),
          ),
          TextButton(onPressed: _loadSlots, child: Text(t('Reload', 'Neu laden'))),
        ]),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: groups
          .map((g) => Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(AppointmentTime.dayLabel(g.key),
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: g.value
                        .map((s) => _chip(AppointmentTime.hm(s.local), _slotUtc == s.startUtc,
                            () => setState(() => _slotUtc = s.startUtc)))
                        .toList(),
                  ),
                ]),
              ))
          .toList(),
    );
  }

  Widget _label(String text, {bool required = false}) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: RichText(
          text: TextSpan(
            text: text,
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w800),
            children: required
                ? const [TextSpan(text: ' *', style: TextStyle(color: AppColors.redText))]
                : const [],
          ),
        ),
      );

  Widget _chip(String label, bool selected, VoidCallback onTap) {
    return InkWell(
      borderRadius: BorderRadius.circular(22),
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: selected ? AppColors.primary : AppColors.surface,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: selected ? AppColors.primary : AppColors.border),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? Colors.white : AppColors.textPrimary,
            fontSize: 14,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          ),
        ),
      ),
    );
  }
}
