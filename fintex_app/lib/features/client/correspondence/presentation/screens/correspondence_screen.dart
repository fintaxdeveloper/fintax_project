import 'package:flutter/material.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/correspondence_screen.dart' as legacy;

class CorrespondenceScreen extends StatelessWidget {
  final UserModel user;

  const CorrespondenceScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    return legacy.CorrespondenceScreen(user: user);
  }
}
