import 'package:flutter/material.dart';
import 'package:loading_animation_widget/loading_animation_widget.dart';
import '../theme/app_colors.dart';

class AppLoadingWidget extends StatelessWidget {

  
  final Color? color;
  final double size;

  const AppLoadingWidget({
    super.key,
    this.color,
    this.size = 36,
  });

  @override
  Widget build(BuildContext context) {
    return LoadingAnimationWidget.hexagonDots(
      color: color ?? AppColors.primary,
      size: size,
    );
  }

  /// Centered loading for screens / cards
  static Widget center({Color? color, double size = 42}) {
    return Center(
      child: AppLoadingWidget(color: color, size: size),
    );
  }

  /// Small indicator for buttons / inline tags
  static Widget small({Color? color, double size = 20}) {
    return AppLoadingWidget(color: color ?? Colors.white, size: size);
  }
}
