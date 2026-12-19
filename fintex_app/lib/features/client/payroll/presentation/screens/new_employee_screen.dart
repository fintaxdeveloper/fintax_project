import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/employee_steps.dart';
import '../widgets/labeled_text_field.dart';
import 'employee_detail_screen.dart';

class NewEmployeeScreen extends StatefulWidget {
  final UserModel user;
  final PayrollEmployee? initialEmployee;
  final int initialStep;
  final Map<String, String>? prefilledFields;
  final Map<String, String>? documentSources;

  const NewEmployeeScreen({
    super.key,
    required this.user,
    this.initialEmployee,
    this.initialStep = 1,
    this.prefilledFields,
    this.documentSources,
  });

  @override
  State<NewEmployeeScreen> createState() => _NewEmployeeScreenState();
}

class _NewEmployeeScreenState extends State<NewEmployeeScreen> {
  int _currentStep = 1;
  final int _totalSteps = 9;
  bool _submitting = false;
  bool _savingDraft = false;
  late Map<String, String> _docSources;

  @override
  void initState() {
    super.initState();
    _currentStep = widget.initialStep.clamp(1, _totalSteps);
    _docSources = Map<String, String>.from(
      widget.documentSources ?? widget.initialEmployee?.documentSources ?? {},
    );
    final emp = widget.initialEmployee;
    if (emp != null) {
      _firstNameCtrl.text = emp.firstName;
      _lastNameCtrl.text = emp.lastName;
      _birthNameCtrl.text = emp.birthName ?? emp.lastName;
      _birthDateCtrl.text = emp.birthDate ?? '';
      _birthPlaceCtrl.text = emp.birthPlace ?? '';
      if ((emp.gender ?? '').isNotEmpty) _gender = emp.gender!;
      _nationalityCtrl.text = emp.nationality ?? '';
      _streetCtrl.text = emp.street ?? '';
      _houseNoCtrl.text = emp.houseNumber ?? '';
      _cityCtrl.text = emp.city ?? '';
      _zipCtrl.text = emp.postalCode ?? '';
      _contactCtrl.text = emp.email?.isNotEmpty == true
          ? emp.email!
          : (emp.phone ?? '');
      _hasSvNumber = emp.hasSvNumber;
      _svNumberCtrl.text = emp.svNumber ?? '';
      _isStatutoryHealth = emp.isStatutoryHealth;
      _healthFundCtrl.text = emp.healthFund ?? '';
      _taxIdCtrl.text = emp.taxId ?? '';
      if ((emp.denomination ?? '').isNotEmpty) {
        _denomination = emp.denomination!;
      }
      _hasChildren = emp.hasChildren;
      _childNameCtrl.text = emp.childName ?? '';
      _childBirthDateCtrl.text = emp.childBirthDate ?? '';
      _accountHolderCtrl.text = emp.accountHolder ?? emp.name;
      _ibanCtrl.text = emp.iban ?? '';
      _bicCtrl.text = emp.bic ?? '';
      _startDateCtrl.text = emp.startDate;
      _fixedTermCtrl.text = emp.fixedTermUntil ?? '';
      _jobTitleCtrl.text = emp.position;
      if ((emp.employmentType ?? '').isNotEmpty &&
          emp.employmentType != 'Sofortmeldung') {
        _employmentType = emp.employmentType!.startsWith('Minijob')
            ? 'Minijob bis 603 €'
            : emp.employmentType!;
      }
      _hoursPerWeekCtrl.text = emp.hoursPerWeek ?? '';
      _vacationDaysCtrl.text = emp.vacationDays ?? '';
      _wageAmountCtrl.text = emp.wageAmount ?? '';
    }
    final pre = widget.prefilledFields;
    if (pre != null && pre.isNotEmpty) {
      // Clear hardcoded demo defaults when populating from scanned employee documents
      _lastNameCtrl.clear();
      _firstNameCtrl.clear();
      _birthNameCtrl.clear();
      _birthDateCtrl.clear();
      _birthPlaceCtrl.clear();
      _nationalityCtrl.clear();
      _streetCtrl.clear();
      _houseNoCtrl.clear();
      _cityCtrl.clear();
      _zipCtrl.clear();
      _svNumberCtrl.clear();
      _healthFundCtrl.clear();
      _taxIdCtrl.clear();
      _childNameCtrl.clear();
      _childBirthDateCtrl.clear();
      _hasChildren = false;
      _hasSvNumber = false;
      _accountHolderCtrl.clear();
      _ibanCtrl.clear();
      _bicCtrl.clear();

      if ((pre['first_name'] ?? '').isNotEmpty) _firstNameCtrl.text = pre['first_name']!;
      if ((pre['last_name'] ?? '').isNotEmpty) {
        _lastNameCtrl.text = pre['last_name']!;
        _birthNameCtrl.text = pre['birth_name']?.isNotEmpty == true
            ? pre['birth_name']!
            : pre['last_name']!;
      }
      if ((pre['birth_name'] ?? '').isNotEmpty) _birthNameCtrl.text = pre['birth_name']!;
      if ((pre['birth_date'] ?? '').isNotEmpty) _birthDateCtrl.text = pre['birth_date']!;
      if ((pre['birth_place'] ?? '').isNotEmpty) _birthPlaceCtrl.text = pre['birth_place']!;
      if ((pre['gender'] ?? '').isNotEmpty) _gender = pre['gender']!;
      if ((pre['nationality'] ?? '').isNotEmpty) _nationalityCtrl.text = pre['nationality']!;
      if ((pre['street'] ?? '').isNotEmpty) _streetCtrl.text = pre['street']!;
      if ((pre['house_number'] ?? '').isNotEmpty) _houseNoCtrl.text = pre['house_number']!;
      if ((pre['sv_number'] ?? '').isNotEmpty) {
        _hasSvNumber = true;
        _svNumberCtrl.text = pre['sv_number']!;
      }
      if ((pre['tax_id'] ?? '').isNotEmpty) _taxIdCtrl.text = pre['tax_id']!;
      if ((pre['iban'] ?? '').isNotEmpty) _ibanCtrl.text = pre['iban']!;
      if ((pre['bic'] ?? '').isNotEmpty) _bicCtrl.text = pre['bic']!;
      if ((pre['postal_code'] ?? '').isNotEmpty) _zipCtrl.text = pre['postal_code']!;
      if ((pre['city'] ?? '').isNotEmpty) _cityCtrl.text = pre['city']!;
      if ((pre['health_fund'] ?? '').isNotEmpty) _healthFundCtrl.text = pre['health_fund']!;
      if ((pre['wage_amount'] ?? '').isNotEmpty) _wageAmountCtrl.text = pre['wage_amount']!;
      if ((pre['hours_per_week'] ?? '').isNotEmpty) _hoursPerWeekCtrl.text = pre['hours_per_week']!;
      if ((pre['account_holder'] ?? '').isNotEmpty) {
        _accountHolderCtrl.text = pre['account_holder']!;
      } else if (_firstNameCtrl.text.isNotEmpty || _lastNameCtrl.text.isNotEmpty) {
        _accountHolderCtrl.text = '${_firstNameCtrl.text} ${_lastNameCtrl.text}'.trim();
      }
    }
  }

  // Step 1: Personal
  final _lastNameCtrl = TextEditingController();
  final _firstNameCtrl = TextEditingController();
  final _birthNameCtrl = TextEditingController();
  final _birthDateCtrl = TextEditingController();
  final _birthPlaceCtrl = TextEditingController();
  String _gender = 'männlich';
  final _nationalityCtrl = TextEditingController();
  final _streetCtrl = TextEditingController();
  final _houseNoCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _zipCtrl = TextEditingController();
  final _contactCtrl = TextEditingController();

  // Step 2: Social Security
  bool _hasSvNumber = false;
  final _svNumberCtrl = TextEditingController();
  bool _isStatutoryHealth = true;
  final _healthFundCtrl = TextEditingController();

  // Step 3: Tax
  final _taxIdCtrl = TextEditingController();
  String _denomination = 'keine';

  // Step 4: Children
  bool _hasChildren = false;
  final _childNameCtrl = TextEditingController();
  final _childBirthDateCtrl = TextEditingController();

  // Step 5: Status & Other Jobs
  String _currentStatus = 'Arbeitnehmer';
  String _otherJob = 'nein';
  final _employerCtrl = TextEditingController();
  final _monthlyPayCtrl = TextEditingController();
  final _sinceCtrl = TextEditingController();

  // Step 6: Education
  String _schoolEdu = 'Mittlere Reife';
  String _profEdu = 'Berufsausbildung';

  // Step 7: Bank Details
  final _accountHolderCtrl = TextEditingController();
  final _ibanCtrl = TextEditingController();
  final _bicCtrl = TextEditingController();

  // Step 8: Employment terms
  final _startDateCtrl = TextEditingController();
  final _fixedTermCtrl = TextEditingController();
  final _jobTitleCtrl = TextEditingController();
  String _employmentType = 'Vollzeit';
  final _hoursPerWeekCtrl = TextEditingController();
  final _vacationDaysCtrl = TextEditingController();
  final _wageAmountCtrl = TextEditingController();

  // Step 9: Confirm
  bool _confirm1 = true;
  bool _confirm2 = true;

  @override
  void dispose() {
    _lastNameCtrl.dispose();
    _firstNameCtrl.dispose();
    _birthNameCtrl.dispose();
    _birthDateCtrl.dispose();
    _birthPlaceCtrl.dispose();
    _nationalityCtrl.dispose();
    _streetCtrl.dispose();
    _houseNoCtrl.dispose();
    _cityCtrl.dispose();
    _zipCtrl.dispose();
    _contactCtrl.dispose();
    _svNumberCtrl.dispose();
    _healthFundCtrl.dispose();
    _taxIdCtrl.dispose();
    _childNameCtrl.dispose();
    _childBirthDateCtrl.dispose();
    _employerCtrl.dispose();
    _monthlyPayCtrl.dispose();
    _sinceCtrl.dispose();
    _accountHolderCtrl.dispose();
    _ibanCtrl.dispose();
    _bicCtrl.dispose();
    _startDateCtrl.dispose();
    _fixedTermCtrl.dispose();
    _jobTitleCtrl.dispose();
    _hoursPerWeekCtrl.dispose();
    _vacationDaysCtrl.dispose();
    _wageAmountCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickDate(TextEditingController controller) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime.now(),
      firstDate: DateTime(1900),
      lastDate: DateTime(2100),
    );
    if (picked != null) {
      controller.text = '${picked.day.toString().padLeft(2, '0')}.${picked.month.toString().padLeft(2, '0')}.${picked.year}';
    }
  }

  Map<String, dynamic> _buildPayload(String empCode) {
    final firstName = _firstNameCtrl.text.trim();
    final lastName = _lastNameCtrl.text.trim();
    final position = _jobTitleCtrl.text.trim().isNotEmpty
        ? _jobTitleCtrl.text.trim()
        : 'Employee';
    final contact = _contactCtrl.text.trim();
    final isEmail = contact.contains('@');

    return {
      if (widget.initialEmployee != null) 'id': widget.initialEmployee!.id,
      'client_id': widget.user.id,
      'employee_code': widget.initialEmployee?.employeeId.isNotEmpty == true
          ? widget.initialEmployee!.employeeId
          : empCode,
      'first_name': firstName,
      'last_name': lastName,
      'birth_name': _birthNameCtrl.text.trim().isNotEmpty
          ? _birthNameCtrl.text.trim()
          : lastName,
      'birth_date': _birthDateCtrl.text.trim(),
      'birth_place': _birthPlaceCtrl.text.trim(),
      'gender': _gender,
      'nationality': _nationalityCtrl.text.trim(),
      'street': _streetCtrl.text.trim(),
      'house_number': _houseNoCtrl.text.trim(),
      'postal_code': _zipCtrl.text.trim(),
      'city': _cityCtrl.text.trim(),
      'email': isEmail ? contact : '',
      'phone': isEmail ? '' : contact,
      'has_sv_number': _hasSvNumber,
      'sv_number': _hasSvNumber ? _svNumberCtrl.text.trim() : '',
      'is_statutory_health': _isStatutoryHealth,
      'health_fund': _healthFundCtrl.text.trim(),
      'tax_id': _taxIdCtrl.text.trim(),
      'denomination': _denomination,
      'has_children': _hasChildren,
      'child_name': _hasChildren ? _childNameCtrl.text.trim() : '',
      'child_birth_date': _hasChildren ? _childBirthDateCtrl.text.trim() : '',
      'current_status': _currentStatus,
      'other_job': _otherJob,
      'other_employer': _otherJob != 'nein' ? _employerCtrl.text.trim() : '',
      'other_monthly_pay': _otherJob != 'nein' ? _monthlyPayCtrl.text.trim() : '',
      'other_since': _otherJob != 'nein' ? _sinceCtrl.text.trim() : '',
      'school_education': _schoolEdu,
      'vocational_education': _profEdu,
      'account_holder': _accountHolderCtrl.text.trim().isNotEmpty
          ? _accountHolderCtrl.text.trim()
          : '$firstName $lastName'.trim(),
      'iban': _ibanCtrl.text.trim(),
      'bic': _bicCtrl.text.trim(),
      'start_date': _startDateCtrl.text.trim(),
      'fixed_term_until': _fixedTermCtrl.text.trim(),
      'job_title': position,
      'employment_type': _employmentType,
      'hours_per_week': _hoursPerWeekCtrl.text.trim(),
      'vacation_days': _vacationDaysCtrl.text.trim(),
      'pay_type': 'Hourly wage',
      'wage_amount': _wageAmountCtrl.text.trim(),
      'resume_step': _currentStep,
      'document_sources': _docSources,
    };
  }

  Future<void> _saveDraft(bool isDe) async {
    setState(() => _savingDraft = true);
    final now = DateTime.now();
    final empCode =
        'MA-${(now.millisecondsSinceEpoch % 1000).toString().padLeft(3, '0')}';
    final payload = _buildPayload(empCode);
    final res = await ApiService.savePayrollEmployeeDraft(payload);
    if (!mounted) return;
    setState(() => _savingDraft = false);
    if (res['success'] == true) {
      AppSnackbar.success(
        context,
        isDe ? 'Entwurf gespeichert' : 'Draft saved',
      );
      Navigator.pop(context, true);
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? (isDe ? 'Speichern fehlgeschlagen' : 'Save failed'))
            .toString(),
      );
    }
  }

  Future<void> _submit() async {
    final firstName = _firstNameCtrl.text.trim();
    final lastName = _lastNameCtrl.text.trim();
    if (firstName.isEmpty || lastName.isEmpty) {
      AppSnackbar.warning(
        context,
        Tr.currentLang == 'de'
            ? 'Bitte Vor- und Nachname eingeben.'
            : 'Please enter first and last name.',
      );
      return;
    }

    setState(() => _submitting = true);
    final now = DateTime.now();
    final empCode =
        'MA-${(now.millisecondsSinceEpoch % 1000).toString().padLeft(3, '0')}';
    final payload = _buildPayload(empCode);
    payload['onboarding_status'] = 'IN_REVIEW';

    final res = widget.initialEmployee != null
        ? await ApiService.updatePayrollEmployee(
            widget.initialEmployee!.id,
            payload,
          )
        : await ApiService.createPayrollEmployee(payload);

    if (!mounted) return;
    setState(() => _submitting = false);

    if (res['success'] == true && res['employee'] is PayrollEmployee) {
      final created = res['employee'] as PayrollEmployee;
      AppSnackbar.success(
        context,
        Tr.get('employeeCreated').replaceAll('{name}', created.name),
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
        res['error']?.toString() ?? Tr.get('errSaveEmployee'),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            title: Text(isDe ? 'Neuen Mitarbeiter anlegen' : 'Create New Employee'),
            backgroundColor: AppColors.surface,
            elevation: 0,
          ),
          body: SafeArea(
            child: Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        StepHeader(
                          currentStep: _currentStep,
                          totalSteps: _totalSteps,
                          title: _getStepTitle(_currentStep, isDe),
                        ),
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(22),
                            border: Border.all(color: AppColors.border),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x0C0A4B4E),
                                blurRadius: 14,
                                offset: Offset(0, 4),
                              ),
                            ],
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              _buildStepContent(_currentStep, isDe),
                              const SizedBox(height: 24),
                              StepNavigationButtons(
                                onBack: _currentStep > 1 ? () => setState(() => _currentStep--) : null,
                                onNext: () {
                                  if (_currentStep < _totalSteps) {
                                    setState(() => _currentStep++);
                                  } else {
                                    _submit();
                                  }
                                },
                                isLast: _currentStep == _totalSteps,
                                isSubmitting: _submitting,
                                isDe: isDe,
                              ),
                              const SizedBox(height: 10),
                              SizedBox(
                                width: double.infinity,
                                child: TextButton.icon(
                                  onPressed: (_savingDraft || _submitting)
                                      ? null
                                      : () => _saveDraft(isDe),
                                  icon: _savingDraft
                                      ? const SizedBox(
                                          width: 15,
                                          height: 15,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                            color: AppColors.primary,
                                          ),
                                        )
                                      : const Icon(
                                          Icons.save_outlined,
                                          size: 18,
                                        ),
                                  label: Text(
                                    isDe ? 'Entwurf speichern' : 'Save draft',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                        _buildStepNotes(_currentStep, isDe),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  String _getStepTitle(int step, bool isDe) {
    switch (step) {
      case 1:
        return isDe ? 'Persönliche Angaben' : 'Personal details';
      case 2:
        return isDe ? 'Sozialversicherung' : 'Social security';
      case 3:
        return isDe ? 'Steuerliche Angaben' : 'Tax details';
      case 4:
        return isDe ? 'Kinder' : 'Children';
      case 5:
        return isDe ? 'Status und weitere Jobs' : 'Status and other jobs';
      case 6:
        return isDe ? 'Ausbildung' : 'Education';
      case 7:
        return isDe ? 'Bankverbindung' : 'Bank details';
      case 8:
        return isDe ? 'Beschäftigung' : 'Employment terms';
      case 9:
        return isDe ? 'Bestätigen und absenden' : 'Confirm and submit';
      default:
        return '';
    }
  }

  static const Map<String, String> _genderEn = {
    'männlich': 'male',
    'weiblich': 'female',
    'divers': 'diverse',
    'unbestimmt': 'unspecified',
  };

  static const Map<String, String> _denominationEn = {
    'keine': 'none',
    'evangelisch': 'Protestant',
    'röm.-kath.': 'Roman Catholic',
    'altkath.': 'Old Catholic',
    'freireligiös': 'free religious',
    'jüdisch': 'Jewish',
    'sonstige': 'other',
  };

  static const Map<String, String> _statusEn = {
    'Arbeitnehmer': 'Employee',
    'Schüler': 'School pupil',
    'Student': 'University student',
    'Rentner': 'Pensioner',
    'arbeitslos': 'Unemployed',
    'Elternzeit': 'Parental leave',
    'Hausfrau/-mann': 'Homemaker',
    'selbstständig': 'Self-employed',
  };

  static const Map<String, String> _otherJobEn = {
    'nein': 'no',
    'Minijob': 'Mini-job',
    'Hauptjob': 'Main job',
    'kurzfristig': 'Short-term',
  };

  static const Map<String, String> _schoolEduEn = {
    'ohne': 'none',
    'Hauptschule': 'Secondary school (Hauptschule)',
    'Mittlere Reife': 'Intermediate (Mittlere Reife)',
    'Abitur': 'High school (Abitur)',
    'unbekannt': 'unknown',
  };

  static const Map<String, String> _profEduEn = {
    'ohne': 'none',
    'Berufsausbildung': 'Vocational training',
    'Meister': 'Master craftsman (Meister)',
    'Bachelor': 'Bachelor’s degree',
    'Diplom/Master': 'Master’s / Diploma',
    'Promotion': 'Doctorate (PhD)',
    'unbekannt': 'unknown',
  };

  static const Map<String, String> _employmentTypeEn = {
    'Vollzeit': 'Full-time',
    'Teilzeit': 'Part-time',
    'Minijob bis 603 €': 'Mini-job up to €603',
    'Aushilfe kurz': 'Short-term temp',
    'Azubi': 'Apprentice / Trainee',
    'Werkstudent': 'Working student',
  };

  String _trOption(String key, Map<String, String> enMap, bool isDe) {
    if (isDe) return key;
    return enMap[key] ?? key;
  }

  Widget _buildStepContent(int step, bool isDe) {
    switch (step) {
      case 1:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: LabeledTextField(label: isDe ? 'Name *' : 'Last name *', controller: _lastNameCtrl),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: LabeledTextField(label: isDe ? 'Vorname *' : 'First name *', controller: _firstNameCtrl),
                ),
              ],
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Geburtsname *' : 'Birth name *', controller: _birthNameCtrl),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: LabeledTextField(
                    label: isDe ? 'Geburtsdatum *' : 'Birth date *',
                    controller: _birthDateCtrl,
                    readOnly: true,
                    suffixIcon: Icons.calendar_today_rounded,
                    onTap: () => _pickDate(_birthDateCtrl),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: LabeledTextField(label: isDe ? 'Geburtsort *' : 'Birth place *', controller: _birthPlaceCtrl),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Text(isDe ? 'Geschlecht *' : 'Gender *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: ['männlich', 'weiblich', 'divers', 'unbestimmt'].map((g) {
                final sel = _gender == g;
                return ChoiceChip(
                  label: Text(_trOption(g, _genderEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _gender = g),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Staatsangehörigkeit *' : 'Nationality *', controller: _nationalityCtrl),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(flex: 2, child: LabeledTextField(label: isDe ? 'Straße *' : 'Street *', controller: _streetCtrl)),
                const SizedBox(width: 12),
                Expanded(flex: 1, child: LabeledTextField(label: isDe ? 'Nr. *' : 'No. *', controller: _houseNoCtrl)),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(flex: 2, child: LabeledTextField(label: isDe ? 'Ort *' : 'City *', controller: _cityCtrl)),
                const SizedBox(width: 12),
                Expanded(flex: 1, child: LabeledTextField(label: isDe ? 'PLZ *' : 'ZIP *', controller: _zipCtrl)),
              ],
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Telefon / E-Mail' : 'Phone / E-Mail', controller: _contactCtrl),
          ],
        );
      case 2:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(isDe ? 'Hat er/sie eine Sozialversicherungsnummer? *' : 'Does he/she have an SV number? *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(
                  label: Text(isDe ? 'ja' : 'yes'),
                  selected: _hasSvNumber,
                  onSelected: (_) => setState(() => _hasSvNumber = true),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: _hasSvNumber ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
                ChoiceChip(
                  label: Text(isDe ? 'nein' : 'no'),
                  selected: !_hasSvNumber,
                  onSelected: (_) => setState(() => _hasSvNumber = false),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: !_hasSvNumber ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
              ],
            ),
            if (_hasSvNumber) ...[
              const SizedBox(height: 12),
              LabeledTextField(label: isDe ? 'Sozialversicherungsnummer *' : 'SV Number *', controller: _svNumberCtrl),
            ],
            const SizedBox(height: 16),
            Text(isDe ? 'Krankenversicherung *' : 'Health Insurance *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(
                  label: Text(isDe ? 'gesetzlich' : 'statutory'),
                  selected: _isStatutoryHealth,
                  onSelected: (_) => setState(() => _isStatutoryHealth = true),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: _isStatutoryHealth ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
                ChoiceChip(
                  label: Text(isDe ? 'privat' : 'private'),
                  selected: !_isStatutoryHealth,
                  onSelected: (_) => setState(() => _isStatutoryHealth = false),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: !_isStatutoryHealth ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
              ],
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Krankenkasse (Suche) *' : 'Health fund (Search) *', controller: _healthFundCtrl),
          ],
        );
      case 3:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LabeledTextField(label: isDe ? 'Steuer-Identifikationsnummer *' : 'Tax ID *', controller: _taxIdCtrl),
            const SizedBox(height: 16),
            Text(isDe ? 'Konfession *' : 'Denomination *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: ['keine', 'evangelisch', 'röm.-kath.', 'altkath.', 'freireligiös', 'jüdisch', 'sonstige'].map((k) {
                final sel = _denomination == k;
                return ChoiceChip(
                  label: Text(_trOption(k, _denominationEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _denomination = k),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
          ],
        );
      case 4:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(isDe ? 'Hat er/sie Kinder? *' : 'Does he/she have children? *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(
                  label: Text(isDe ? 'ja' : 'yes'),
                  selected: _hasChildren,
                  onSelected: (_) => setState(() => _hasChildren = true),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: _hasChildren ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
                ChoiceChip(
                  label: Text(isDe ? 'nein' : 'no'),
                  selected: !_hasChildren,
                  onSelected: (_) => setState(() => _hasChildren = false),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: !_hasChildren ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                ),
              ],
            ),
            if (_hasChildren) ...[
              const SizedBox(height: 12),
              LabeledTextField(label: isDe ? 'Vorname Kind 1 *' : 'Child 1 First Name *', controller: _childNameCtrl),
              const SizedBox(height: 16),
              LabeledTextField(
                label: isDe ? 'Geb.-Datum *' : 'Birth Date *',
                controller: _childBirthDateCtrl,
                readOnly: true,
                suffixIcon: Icons.calendar_today_rounded,
                onTap: () => _pickDate(_childBirthDateCtrl),
              ),
            ],
          ],
        );
      case 5:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(isDe ? 'Was ist er/sie zurzeit? *' : 'Current status *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: ['Arbeitnehmer', 'Schüler', 'Student', 'Rentner', 'arbeitslos', 'Elternzeit', 'Hausfrau/-mann', 'selbstständig'].map((s) {
                final sel = _currentStatus == s;
                return ChoiceChip(
                  label: Text(_trOption(s, _statusEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _currentStatus = s),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            Text(isDe ? 'Weitere Beschäftigungen? *' : 'Other jobs? *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: ['nein', 'Minijob', 'Hauptjob', 'kurzfristig'].map((j) {
                final sel = _otherJob == j;
                return ChoiceChip(
                  label: Text(_trOption(j, _otherJobEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _otherJob = j),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Arbeitgeber *' : 'Employer *', controller: _employerCtrl),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(child: LabeledTextField(label: isDe ? '€ / Monat *' : '€ / Month *', controller: _monthlyPayCtrl)),
                const SizedBox(width: 12),
                Expanded(child: LabeledTextField(label: isDe ? 'seit *' : 'Since *', controller: _sinceCtrl)),
              ],
            ),
          ],
        );
      case 6:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(isDe ? 'Höchster Schulabschluss *' : 'Highest school education *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: ['ohne', 'Hauptschule', 'Mittlere Reife', 'Abitur', 'unbekannt'].map((sc) {
                final sel = _schoolEdu == sc;
                return ChoiceChip(
                  label: Text(_trOption(sc, _schoolEduEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _schoolEdu = sc),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            Text(isDe ? 'Höchste Berufsausbildung *' : 'Highest professional education *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: ['ohne', 'Berufsausbildung', 'Meister', 'Bachelor', 'Diplom/Master', 'Promotion', 'unbekannt'].map((pr) {
                final sel = _profEdu == pr;
                return ChoiceChip(
                  label: Text(_trOption(pr, _profEduEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _profEdu = pr),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
          ],
        );
      case 7:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LabeledTextField(label: isDe ? 'Kontoinhaber *' : 'Account Holder *', controller: _accountHolderCtrl),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'IBAN *' : 'IBAN *', controller: _ibanCtrl),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'BIC' : 'BIC', controller: _bicCtrl),
          ],
        );
      case 8:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LabeledTextField(
              label: isDe ? 'Wann fängt der Mitarbeiter an? *' : 'Start Date *',
              controller: _startDateCtrl,
              readOnly: true,
              suffixIcon: Icons.calendar_today_rounded,
              onTap: () => _pickDate(_startDateCtrl),
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Was macht der Mitarbeiter bei Ihnen? *' : 'Job Title / Position *', controller: _jobTitleCtrl),
            const SizedBox(height: 16),
            Text(isDe ? 'Wie wird er/sie beschäftigt? *' : 'Employment Type *', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: AppColors.textPrimary)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: ['Vollzeit', 'Teilzeit', 'Minijob bis 603 €', 'Aushilfe kurz', 'Azubi', 'Werkstudent'].map((et) {
                final sel = _employmentType == et;
                return ChoiceChip(
                  label: Text(_trOption(et, _employmentTypeEn, isDe)),
                  selected: sel,
                  onSelected: (_) => setState(() => _employmentType = et),
                  selectedColor: AppColors.primaryLight,
                  labelStyle: TextStyle(color: sel ? AppColors.primary : AppColors.textPrimary, fontWeight: FontWeight.w700),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(child: LabeledTextField(label: isDe ? 'Std./Woche *' : 'Hours/Week *', controller: _hoursPerWeekCtrl)),
                const SizedBox(width: 12),
                Expanded(child: LabeledTextField(label: isDe ? 'Urlaub *' : 'Vacation Days *', controller: _vacationDaysCtrl)),
              ],
            ),
            const SizedBox(height: 16),
            LabeledTextField(label: isDe ? 'Lohn in € *' : 'Wage in € *', controller: _wageAmountCtrl),
          ],
        );
      case 9:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CheckboxListTile(
              title: Text(isDe ? 'Ich bestätige, dass die Angaben mit den Unterlagen des Mitarbeiters übereinstimmen.' : 'I confirm that the details match the employee documents.'),
              value: _confirm1,
              onChanged: (v) => setState(() => _confirm1 = v!),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
            ),
            CheckboxListTile(
              title: Text(isDe ? 'Ich habe die Datenschutzhinweise gelesen.' : 'I have read the privacy policy.'),
              value: _confirm2,
              onChanged: (v) => setState(() => _confirm2 = v!),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
            ),
          ],
        );
      default:
        return Container();
    }
  }

  Widget _buildStepNotes(int step, bool isDe) {
    String note = '';
    switch (step) {
      case 1:
        note = isDe
            ? '• Geburtsname wird automatisch aus dem Nachnamen übernommen.\n• Deutsches Postleitzahlformat: exakt 5 Ziffern.'
            : '• Birth name is prefilled with the last name.\n• German postcode: exactly 5 digits.';
        break;
      case 2:
        note = isDe
            ? '• SV-Nummer nur bei „ja“. Format: 8 Ziffern + Buchstabe + 3 Ziffern.\n• Gesetzliche Kasse wählbar aus Betriebskrankenkassen.'
            : '• SV number only if “yes”. Format: 8 digits + letter + 3 digits.\n• Statutory health funds searchable list.';
        break;
      case 3:
        note = isDe
            ? '• Steuer-Identifikationsnummer: 11 Ziffern, beginnt nicht mit 0.\n• Keine Steuerklasse nötig (wird elektronisch abgerufen).'
            : '• Tax ID: 11 digits, not starting with 0.\n• No tax class field on purpose (retrieved electronically).';
        break;
      case 4:
        note = isDe
            ? '• Erforderlich für den Beitragszuschlag zur Pflegeversicherung.\n• Bei „ja“ Vorname und Geburtsdatum des Kindes angeben.'
            : '• Needed for long-term care insurance rate.\n• If “yes”, provide child first name and birth date.';
        break;
      case 5:
        note = isDe
            ? '• Diese Angaben bestimmen die Personengruppe und Beitragsgruppe.'
            : '• These answers drive the person group and contribution group.';
        break;
      case 6:
        note = isDe
            ? '• Werden als Codes 1–6 / 9 im Meldeverfahren verwendet.'
            : '• Stored as education codes for registration.';
        break;
      case 7:
        note = isDe
            ? '• Kontoinhaber wird vorausgefüllt.\n• IBAN wird auf Leerzeichen & Prüfziffer geprüft.'
            : '• Account holder prefilled.\n• IBAN is checked for spaces and checksum.';
        break;
      case 8:
        note = isDe
            ? '• Vertragsdaten: Beginn, Art, Arbeitszeit, Urlaub und Gehalt.'
            : '• Contract data: start date, job, type, hours, leave, pay.';
        break;
      case 9:
        note = isDe
            ? '• Der Arbeitgeber bestätigt die Angaben für die Personalakte.'
            : '• The employer confirms the data for the personnel file.';
        break;
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.info_outline_rounded, color: AppColors.primary, size: 18),
              const SizedBox(width: 8),
              Text(
                '$step • ${_getStepTitle(step, isDe)}',
                style: const TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w800),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            note,
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5, height: 1.4),
          ),
        ],
      ),
    );
  }
}
