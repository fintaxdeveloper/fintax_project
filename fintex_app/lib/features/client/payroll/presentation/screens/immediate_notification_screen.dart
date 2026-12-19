import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import 'employee_detail_screen.dart';

class ImmediateNotificationScreen extends StatefulWidget {
  final UserModel user;
  final String initialCompanyNumber;

  const ImmediateNotificationScreen({
    super.key,
    required this.user,
    this.initialCompanyNumber = '',
  });

  @override
  State<ImmediateNotificationScreen> createState() =>
      _ImmediateNotificationScreenState();
}

class _ImmediateNotificationScreenState
    extends State<ImmediateNotificationScreen> {
  final _firstNameCtrl = TextEditingController();
  final _lastNameCtrl = TextEditingController();
  final _workDateCtrl = TextEditingController();
  final _startTimeCtrl = TextEditingController(text: '09:00');
  bool _hasSvNumber = true;
  final _svNumberCtrl = TextEditingController();
  // without SV number (§ 28a (4) SGB IV): birth name, date and place, gender, nationality, address
  final _birthNameCtrl = TextEditingController();
  final _birthDateCtrl = TextEditingController();
  final _birthPlaceCtrl = TextEditingController();
  final _nationalityCtrl = TextEditingController();
  final _streetCtrl = TextEditingController();
  final _zipCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  String _gender = 'männlich';
  late final TextEditingController _companyNoCtrl;

  DateTime _selectedDate = DateTime.now().add(const Duration(days: 2));
  TimeOfDay _selectedTime = const TimeOfDay(hour: 9, minute: 0);
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _companyNoCtrl = TextEditingController(text: widget.initialCompanyNumber);
    _workDateCtrl.text = _formatDate(_selectedDate);
  }

  String _formatDate(DateTime dt) =>
      '${dt.day.toString().padLeft(2, '0')}.${dt.month.toString().padLeft(2, '0')}.${dt.year}';

  String _formatTime(TimeOfDay t) =>
      '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  /// 24-working-hour deadline rule:
  /// Weekends don't count; anything sent Friday >= 12:00 counts as Monday 08:00.
  ({bool met, String earliestLabel}) _evaluateDeadline() {
    var effectiveNow = DateTime.now();
    if (effectiveNow.weekday == DateTime.friday && effectiveNow.hour >= 12) {
      effectiveNow = DateTime(
        effectiveNow.year,
        effectiveNow.month,
        effectiveNow.day + 3,
        8,
        0,
      );
    } else if (effectiveNow.weekday == DateTime.saturday) {
      effectiveNow = DateTime(
        effectiveNow.year,
        effectiveNow.month,
        effectiveNow.day + 2,
        8,
        0,
      );
    } else if (effectiveNow.weekday == DateTime.sunday) {
      effectiveNow = DateTime(
        effectiveNow.year,
        effectiveNow.month,
        effectiveNow.day + 1,
        8,
        0,
      );
    }

    var remaining = 24;
    var earliest = effectiveNow;
    while (remaining > 0) {
      earliest = earliest.add(const Duration(hours: 1));
      if (earliest.weekday != DateTime.saturday &&
          earliest.weekday != DateTime.sunday) {
        remaining -= 1;
      }
    }

    final target = DateTime(
      _selectedDate.year,
      _selectedDate.month,
      _selectedDate.day,
      _selectedTime.hour,
      _selectedTime.minute,
    );

    final earliestLabel =
        '${_formatDate(earliest)} ${earliest.hour.toString().padLeft(2, '0')}:${earliest.minute.toString().padLeft(2, '0')}';
    return (met: !target.isBefore(earliest), earliestLabel: earliestLabel);
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDate,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (picked != null) {
      setState(() {
        _selectedDate = picked;
        _workDateCtrl.text = _formatDate(picked);
      });
    }
  }

  Future<void> _pickTime() async {
    final picked = await showTimePicker(
      context: context,
      initialTime: _selectedTime,
    );
    if (picked != null) {
      setState(() {
        _selectedTime = picked;
        _startTimeCtrl.text = _formatTime(picked);
      });
    }
  }

  @override
  void dispose() {
    _firstNameCtrl.dispose();
    _lastNameCtrl.dispose();
    _workDateCtrl.dispose();
    _startTimeCtrl.dispose();
    _svNumberCtrl.dispose();
    _companyNoCtrl.dispose();
    _birthNameCtrl.dispose();
    _birthDateCtrl.dispose();
    _birthPlaceCtrl.dispose();
    _nationalityCtrl.dispose();
    _streetCtrl.dispose();
    _zipCtrl.dispose();
    _cityCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit(bool isDe) async {
    final firstName = _firstNameCtrl.text.trim();
    final lastName = _lastNameCtrl.text.trim();
    if (firstName.isEmpty || lastName.isEmpty) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Bitte Vor- und Nachname eingeben.'
            : 'Please enter first and last name.',
      );
      return;
    }
    if (!_hasSvNumber &&
        [_birthNameCtrl, _birthDateCtrl, _birthPlaceCtrl, _nationalityCtrl, _streetCtrl, _zipCtrl, _cityCtrl]
            .any((c) => c.text.trim().isEmpty)) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Ohne SV-Nummer: bitte Geburtsname, -datum, -ort, Geschlecht, Staatsangehörigkeit und Adresse eingeben.'
            : 'Without SV number: please enter birth name, date and place of birth, gender, nationality and address.',
      );
      return;
    }
    if (_hasSvNumber && _svNumberCtrl.text.trim().isEmpty) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Bitte Sozialversicherungsnummer eingeben.'
            : 'Please enter the social security number.',
      );
      return;
    }

    setState(() => _submitting = true);
    final res = await ApiService.submitImmediateNotification({
      'client_id': widget.user.id,
      'first_name': firstName,
      'last_name': lastName,
      'start_date': _workDateCtrl.text.trim(),
      'start_time': _startTimeCtrl.text.trim(),
      'has_sv_number': _hasSvNumber,
      'sv_number': _hasSvNumber ? _svNumberCtrl.text.trim() : '',
      if (!_hasSvNumber) ...{
        'birth_name': _birthNameCtrl.text.trim(),
        'birth_date': _birthDateCtrl.text.trim(),
        'birth_place': _birthPlaceCtrl.text.trim(),
        'gender': _gender,
        'nationality': _nationalityCtrl.text.trim(),
        'street': _streetCtrl.text.trim(),
        'postal_code': _zipCtrl.text.trim(),
        'city': _cityCtrl.text.trim(),
      },
      'company_number': _companyNoCtrl.text.trim(),
    });
    if (!mounted) return;
    setState(() => _submitting = false);

    if (res['success'] == true && res['employee'] is PayrollEmployee) {
      final created = res['employee'] as PayrollEmployee;
      AppSnackbar.success(
        context,
        isDe
            ? 'Sofortmeldung erfolgreich gesendet!'
            : 'Immediate notification sent successfully!',
      );
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => EmployeeDetailScreen(
            user: widget.user,
            employee: created,
          ),
        ),
      );
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ??
                (isDe
                    ? 'Sofortmeldung konnte nicht gesendet werden.'
                    : 'Could not send immediate notification.'))
            .toString(),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final deadline = _evaluateDeadline();

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Sofortmeldung' : 'Immediate notification',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                    children: [
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFF78350F),
                          borderRadius: BorderRadius.circular(18),
                          border: Border.all(color: const Color(0xFF92400E)),
                        ),
                        child: Text(
                          isDe
                              ? 'Bitte mindestens 24 Stunden vor Arbeitsbeginn senden. Es zählen nur Werktage: ab Freitag 12 Uhr gilt es als am Montag eingegangen.'
                              : 'Please send at least 24 hours before work starts. Only weekdays count: from Friday 12 noon, it counts as received on Monday.',
                          style: const TextStyle(
                            color: Color(0xFFFDE68A),
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            height: 1.35,
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                      _buildTextField(
                        isDe ? 'Vorname *' : 'First name *',
                        _firstNameCtrl,
                        hint: 'Ali',
                      ),
                      const SizedBox(height: 16),
                      _buildTextField(
                        isDe ? 'Nachname *' : 'Last name *',
                        _lastNameCtrl,
                        hint: 'Rahimi',
                      ),
                      const SizedBox(height: 16),
                      _buildTextField(
                        isDe ? 'Erster Arbeitstag *' : 'First working day *',
                        _workDateCtrl,
                        readOnly: true,
                        onTap: _pickDate,
                        suffixIcon: Icons.calendar_today_rounded,
                      ),
                      const SizedBox(height: 16),
                      _buildTextField(
                        isDe ? 'Startzeit *' : 'Start time *',
                        _startTimeCtrl,
                        readOnly: true,
                        onTap: _pickTime,
                        suffixIcon: Icons.access_time_rounded,
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: deadline.met
                              ? const Color(0xFF0F2C24)
                              : const Color(0xFF7F1D1D),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: deadline.met
                                ? const Color(0xFF10B981)
                                : const Color(0xFFEF4444),
                          ),
                        ),
                        child: Text(
                          deadline.met
                              ? (isDe ? 'Frist eingehalten.' : 'Deadline met.')
                              : (isDe
                                  ? 'Zu kurzfristig – frühestmöglicher Start: ${deadline.earliestLabel}. Bitte rufen Sie uns an.'
                                  : 'Too late – earliest possible start: ${deadline.earliestLabel}. Please call us.'),
                          style: TextStyle(
                            color: deadline.met
                                ? const Color(0xFF6EE7B7)
                                : const Color(0xFFFCA5A5),
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        isDe
                            ? 'Hat der Mitarbeiter eine Sozialversicherungsnummer? *'
                            : 'Does the employee have a social security number? *',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          ChoiceChip(
                            label: Text(AppTranslations.translate('yes')),
                            selected: _hasSvNumber,
                            onSelected: (_) =>
                                setState(() => _hasSvNumber = true),
                          ),
                          const SizedBox(width: 10),
                          ChoiceChip(
                            label: Text(AppTranslations.translate('no')),
                            selected: !_hasSvNumber,
                            onSelected: (_) =>
                                setState(() => _hasSvNumber = false),
                          ),
                        ],
                      ),
                      if (_hasSvNumber) ...[
                        const SizedBox(height: 16),
                        _buildTextField(
                          isDe
                              ? 'Sozialversicherungsnummer *'
                              : 'Social security number *',
                          _svNumberCtrl,
                          hint: '12 010199 R 015',
                        ),
                      ] else ...[
                        const SizedBox(height: 16),
                        _buildTextField(isDe ? 'Geburtsname *' : 'Birth name *', _birthNameCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'Geburtsdatum (TT.MM.JJJJ) *' : 'Date of birth (DD.MM.YYYY) *', _birthDateCtrl, hint: '01.01.1990'),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'Geburtsort *' : 'Place of birth *', _birthPlaceCtrl),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          children: [
                            for (final g in const ['männlich', 'weiblich', 'divers'])
                              ChoiceChip(
                                label: Text(isDe ? g : (g == 'männlich' ? 'male' : g == 'weiblich' ? 'female' : 'diverse')),
                                selected: _gender == g,
                                onSelected: (_) => setState(() => _gender = g),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'Staatsangehörigkeit *' : 'Nationality *', _nationalityCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'Straße und Nr. *' : 'Street and no. *', _streetCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'PLZ *' : 'ZIP *', _zipCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(isDe ? 'Ort *' : 'City *', _cityCtrl),
                      ],
                      const SizedBox(height: 16),
                      _buildTextField(
                        isDe
                            ? 'Betriebsnummer (aus Ihren Stammdaten)'
                            : 'Company number (from your master data)',
                        _companyNoCtrl,
                        hint: '12345678',
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  decoration: const BoxDecoration(
                    color: AppColors.background,
                    border: Border(top: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: TextButton(
                          onPressed: () => Navigator.pop(context),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: Text(
                            isDe ? 'Abbrechen' : 'Cancel',
                            style: const TextStyle(
                              color: AppColors.textSecondary,
                              fontWeight: FontWeight.w700,
                              fontSize: 15,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            elevation: 0,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          onPressed: _submitting ? null : () => _submit(isDe),
                          child: _submitting
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    color: Colors.white,
                                    strokeWidth: 2,
                                  ),
                                )
                              : Text(
                                  isDe
                                      ? 'Sofortmeldung senden'
                                      : 'Send immediate notification',
                                  style: const TextStyle(
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildTextField(
    String label,
    TextEditingController ctrl, {
    String? hint,
    IconData? suffixIcon,
    bool readOnly = false,
    VoidCallback? onTap,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 13,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: ctrl,
          readOnly: readOnly,
          onTap: onTap,
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 14.5,
            fontWeight: FontWeight.w600,
          ),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: const TextStyle(color: AppColors.textTertiary),
            suffixIcon: suffixIcon != null
                ? Icon(suffixIcon, color: AppColors.textSecondary, size: 18)
                : null,
            filled: true,
            fillColor: AppColors.surface,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(color: AppColors.primary),
            ),
          ),
        ),
      ],
    );
  }
}
