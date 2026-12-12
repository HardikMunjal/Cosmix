import { Module } from '@nestjs/common';
import { WellnessController } from './wellness.controller';
import { WellnessService } from './wellness.service';
import { WellnessStorageService } from './wellness-storage.service';
import { StravaService } from './strava.service';
import { GoogleFitService } from './google-fit.service';
import { HarborService } from './harbor.service';

@Module({
  controllers: [WellnessController],
  providers: [WellnessService, WellnessStorageService, StravaService, GoogleFitService, HarborService],
  exports: [WellnessService, WellnessStorageService, StravaService, GoogleFitService, HarborService],
})
export class WellnessModule {}