cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.7.2"
  sha256 arm:   "2cf46b6ee12594c5cf01110292778de4c4840f030e5dea0e2342e16b595f2b44",
         intel: "115a145ff2f8ab48579a73144d271752c1447cc41838bba022e80a7729f533f1"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
